// Signs in with the program that people install, against a real instance. The person who allows it
// has a browser session of their own, and the page they see is checked in terminals.mts.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { chmodSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type RequestListener } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";

import {
  currentActor,
  debugDir,
  freePort,
  inLanes,
  post,
  sessionCookie,
  workspacePassword,
  type Session,
} from "./support.mts";
import { expect, seedTeam } from "./team.mts";
import { terminals } from "./terminals.mts";
import { certificate, startHttpsProxy } from "../../../scripts/https-proxy.ts";
import type { Postgres } from "../../../scripts/postgres.ts";

type Problem = { error: string; message: string; next: string };
type Env = Record<string, string | undefined>;
type Ran = { code: number | null; output: string; notes: string };

const program = path.join(debugDir, "snowblocks");

/** One user of this machine, with settings of their own. */
function user(folder: string, settings: Env = {}) {
  mkdirSync(folder);
  const config = path.join(folder, "settings");
  const env = {
    ...process.env,
    ...{ SNOWBLOCKS_CONFIG_DIR: config, SNOWBLOCKS_API_URL: undefined, SSL_CERT_FILE: undefined },
    ...{ TERM: "xterm-256color", NO_COLOR: undefined, BROWSER: undefined },
    ...settings,
  };
  function start(command: string, args: string[], extra: Env) {
    const child = spawn(command, args, {
      cwd: folder,
      env: { ...env, ...extra },
      timeout: 40_000,
    });
    let [output, notes] = ["", ""];
    const heard = new Set<() => void>();
    const hear = (stream: typeof child.stdout, add: (text: string) => void) =>
      stream.setEncoding("utf8").on("data", (text: string) => {
        add(text);
        for (const one of heard) one();
      });
    hear(child.stdout, (text) => (output += text));
    hear(child.stderr, (text) => (notes += text));
    const ended = once(child, "close").then(([code]): Ran => {
      // Whatever else it says, it never shows the session.
      if (readdirSync(folder).includes("settings"))
        assert(!(output + notes).includes(kept()?.token ?? "\0"), "It shows the session");
      return { code: code as number | null, output, notes };
    });
    return {
      ended,
      input: child.stdin,
      /** Wait until it has said this, and give what fits. */
      says: (what: RegExp) =>
        new Promise<RegExpExecArray>((resolve, reject) => {
          const look = () => {
            const found = what.exec(output + notes);
            if (found) resolve(found);
          };
          heard.add(look);
          look();
          void ended.then((ran) => reject(new Error("It ended: " + JSON.stringify(ran))));
        }),
    };
  }
  const file = path.join(config, "session.json");
  const kept = () =>
    readdirSync(config).includes("session.json")
      ? (JSON.parse(readFileSync(file, "utf8")) as { token: string; address: string })
      : undefined;
  return {
    ...{ file, kept, folder },
    /** With pipes, as another program would. */
    run: (args: string[], extra: Env = {}) => {
      const child = start(program, args, extra);
      child.input.end();
      return child;
    },
    /** In a terminal, as a person would. `script` makes one, and on macOS it wants no socket. */
    type: (args: string[], extra: Env = {}) => {
      const line = [program, ...args];
      const inside =
        process.platform === "darwin"
          ? ["-q", "/dev/null", ...line]
          : ["-qec", line.map((word) => `'${word}'`).join(" "), "/dev/null"];
      return start("sh", ["-c", 'cat | script "$@"', "sh", ...inside], extra);
    },
  };
}

const failed = async (ended: Promise<Ran>, code: number, error: string) => {
  const ran = await ended;
  assert.equal(ran.code, code, ran.output + ran.notes);
  const problem = JSON.parse(ran.output) as Problem;
  assert.equal(problem.error, error, ran.output);
  assert(problem.next.length > 10, ran.output);
  return problem;
};
const link = /^ {2}(https?:\/\/\S+\/connect\/([0-9a-f]{32}))\r?$/m;

/** Stands where an instance is expected. It counts who connects, also without a request. */
async function stand(answer: RequestListener, identity?: ReturnType<typeof certificate>) {
  const seen = { connections: 0, requests: 0 };
  const count: RequestListener = (request, response) => {
    seen.requests++;
    answer(request, response);
  };
  const server = identity ? createHttpsServer(identity, count) : createHttpServer(count);
  server.on("connection", () => seen.connections++);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  return {
    ...{ seen, port: address.port, url: `http://127.0.0.1:${String(address.port)}` },
    async close() {
      const closed = once(server, "close");
      server.close();
      server.closeAllConnections();
      await closed;
    },
  };
}

export async function checkLogin(database: Postgres) {
  const publicPort = await freePort();
  const publicOrigin = `https://north.localhost:${String(publicPort)}`;
  const { running, instance_id } = await seedTeam(database, "login-code", undefined, {
    SNOWBLOCKS_PUBLIC_ORIGIN: publicOrigin,
  });
  const { url } = running;
  const users = path.join(database.socket, "users");
  mkdirSync(users);
  const someone = (name: string, settings?: Env) => user(path.join(users, name), settings);

  /** A person with a browser. Each case has its own, because their sessions are compared. */
  async function person(username: string) {
    const cookie = sessionCookie(
      await post(url, "sign-in", { instance_id, username, password: workspacePassword }),
    );
    const actor = await currentActor(url, cookie);
    const { answer, look } = terminals(url, { cookie, actor });
    return {
      ...{ cookie, actor, look },
      allow: async (request: string) => {
        await expect(await answer(request, true), 204);
      },
      refuse: async (request: string) => {
        await expect(await answer(request, false), 204);
      },
      /** Their sessions from a terminal. */
      terminals: async () =>
        (
          JSON.parse(await expect(await post(url, "sessions", actor, cookie), 200)) as Session[]
        ).filter(({ device }) => device.startsWith("CLI on ")),
      end: async (session_id: string) => {
        await expect(await post(url, "sessions/revoke", { actor, session_id }, cookie), 204);
      },
    };
  }

  /** Passes everything on to the instance, unless `change` answers itself. */
  const between = (change: (request: Parameters<RequestListener>[0]) => object | "lost" | void) =>
    stand((request, response) => {
      void (async () => {
        const body = Buffer.concat(await request.toArray());
        const changed = change(request);
        if (changed && changed !== "lost")
          return void response
            .writeHead(200, { "content-type": "application/json" })
            .end(JSON.stringify(changed));
        const { authorization } = request.headers;
        const answer = await fetch(url + request.url!, {
          method: request.method!,
          headers: { "content-type": "application/json", ...(authorization && { authorization }) },
          ...(request.method !== "GET" && { body }),
        });
        if (changed === "lost") return void response.destroy();
        response.writeHead(answer.status, { "content-type": "application/json" });
        response.end(await answer.text());
      })();
    });

  await inLanes(
    {
      async "in a terminal"() {
        const alex = await person("alex");
        const at = someone("alex");
        const browser = path.join(at.folder, "browser");
        writeFileSync(browser, '#!/bin/sh\necho "$1" >> "$0.opened"\n');
        chmodSync(browser, 0o700);
        const login = at.type(["login", url], { BROWSER: browser });
        const [, address, request] = await login.says(link);
        const [, code] = await login.says(/^ {2}Code {2}(\S+)\r?$/m);
        const [, waiting] = await login.says(/(\S*Press Enter to open it here\. Waiting…\S*)/);
        assert.equal(waiting, "\u001b[38;5;208mPress Enter to open it here. Waiting…\u001b[0m");
        const seen = await expect(await alex.look(request!), 200);
        assert.equal((JSON.parse(seen) as { code: string }).code, code);
        login.input.write("\n");
        for (let i = 0; !readdirSync(at.folder).includes("browser.opened"); i++) {
          assert(i < 100, "Enter opened nothing");
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        assert.equal(readFileSync(browser + ".opened", "utf8"), address + "\n");
        assert.equal(at.kept(), undefined);
        await alex.allow(request!);
        await login.says(/^ {2}\S*✓\S* Signed in as alex\r?$/m);
        login.input.end();
        const { code: exit, output } = await login.ended;
        assert.equal(exit, 0);
        assert(!output.includes("{"), "A person reads JSON");
        for (const line of output.split(/\r?\n/))
          assert(line === "" || line.includes("  ") || line.startsWith("^D"), line);
        assert.equal(statSync(at.file).mode & 0o777, 0o600);
        assert.equal(statSync(path.dirname(at.file)).mode & 0o777, 0o700);
        assert.deepEqual(readdirSync(path.dirname(at.file)), ["session.json"]);

        // What it does from now on, it does as Alex, and without an address.
        const { output: list, code: done } = await at.run(["api", "listWorkspaces"]).ended;
        assert.equal(done, 0, list);
        const { workspaces } = JSON.parse(list) as { workspaces: { name: string }[] };
        assert.deepEqual(workspaces.map(({ name }) => name).toSorted(), ["North", "South"]);
        const blocks = await at.run(["block", "list", "-w", "North"]).ended;
        assert.equal(blocks.code, 0, blocks.output);
        const { workspace } = JSON.parse(blocks.output) as { workspace: { role: string } };
        assert.equal(workspace.role, "owner");
        const [session, ...more] = await alex.terminals();
        assert(session && !more.length);
        await alex.end(session.id);
        const ended = await failed(at.run(["api", "listWorkspaces"]).ended, 1, "unauthorized");
        assert.match(ended.next, /snowblocks login/);
      },

      async "nobody allows it"() {
        const bea = await person("bea");
        const at = someone("bea");
        const refused = at.run(["login", url]);
        await bea.refuse((await refused.says(link))[2]!);
        const problem = await failed(refused.ended, 1, "sign_in_refused");
        assert.match(problem.message, /chose not to allow it/);
        assert(problem.next.includes(`snowblocks login ${url}`), problem.next);
        const { notes } = await refused.ended;
        assert(!notes.includes("Enter") && !notes.includes("\u001b"), notes);

        const late = at.run(["login", url]);
        const [, , request] = await late.says(link);
        database.sql(
          `UPDATE terminal_requests SET expires_at = now()
           WHERE link_hash = sha256(convert_to('${request!}', 'UTF8'))`,
        );
        await failed(late.ended, 1, "sign_in_expired");
        assert.equal(at.kept(), undefined);
        assert.deepEqual(await bea.terminals(), []);
        // Without a sign-in it says how to get one.
        assert.match(
          (await failed(at.run(["api", "getHealth"]).ended, 2, "no_address")).next,
          /login/,
        );

        // The same for a person, in words.
        const typed = at.type(["login", url], { NO_COLOR: "1" });
        await bea.refuse((await typed.says(link))[2]!);
        await typed.says(/^ {2}✗ Someone chose not to allow it, so nobody is signed in\.\r?$/m);
        typed.input.end();
        const { code, output } = await typed.ended;
        assert.equal(code, 1);
        assert(!output.includes("\u001b") && !output.includes("{"), output);
      },

      async "the answer with the session is lost"() {
        const cam = await person("cam");
        const at = someone("cam");
        let allowed = false;
        const lossy = await between((request) => {
          if (allowed && request.url!.endsWith("/collect")) {
            allowed = false;
            return "lost";
          }
        });
        const login = at.run(["login", lossy.url]);
        await cam.allow((await login.says(link))[2]!);
        allowed = true;
        await failed(login.ended, 1, "sign_in_used");
        assert.deepEqual(await cam.terminals(), []);
        assert.equal(at.kept(), undefined);
        await lossy.close();
      },

      async "another instance took over the address"() {
        const dev = await person("dev");
        const at = someone("dev");
        let other = false;
        const shown: [string, string][] = [];
        const place = await between((request) => {
          if (!other) return;
          shown.push([request.url!, request.headers.authorization ?? "nobody"]);
          // It is as healthy as the one before.
          if (request.url === "/api/health") return;
          return { status: "claimed", instance_id: crypto.randomUUID() };
        });
        const login = at.run(["login", place.url]);
        await dev.allow((await login.says(link))[2]!);
        const { code, output } = await login.ended;
        assert.equal(code, 0, output);
        assert.deepEqual(JSON.parse(output), {
          ...{ address: place.url, instance_id, username: "dev" },
        });
        assert.equal((await at.run(["api", "listSessions"]).ended).code, 0);
        other = true;
        await failed(at.run(["api", "listSessions"]).ended, 2, "other_instance");
        assert.deepEqual(shown, [
          ["/api/health", "nobody"],
          ["/api/readiness", "nobody"],
        ]);
        await place.close();
        // Its own session is not for another address either.
        await failed(at.run(["api", "listSessions", "--url", url]).ended, 2, "usage");
      },

      async "through an HTTPS proxy"() {
        const guest = await person("guest");
        const proxy = await startHttpsProxy({ "north.localhost": url }, { port: publicPort });
        const trusted = path.join(users, "proxy.pem");
        writeFileSync(trusted, proxy.certificate);
        const at = someone("guest", { SSL_CERT_FILE: trusted });
        const login = at.run(["login", publicOrigin]);
        const [, address, request] = await login.says(link);
        assert(address!.startsWith(publicOrigin + "/connect/"), address);
        await login.says(/Open this link on any device:/);
        await guest.allow(request!);
        const { code, output } = await login.ended;
        assert.equal(code, 0, output);
        assert.equal(at.kept()?.address, publicOrigin);
        assert.equal((await at.run(["api", "listSessions"]).ended).code, 0);
        // The session is there, and still nothing goes to whoever cannot prove the name.
        const doubted = at.run(["api", "listSessions"], { SSL_CERT_FILE: undefined });
        await failed(doubted.ended, 2, "no_secure_connection");
        await proxy.close();
      },

      async "refused before anything is sent"() {
        const at = someone("careful");
        const answer: RequestListener = (_, response) => response.end("{}");
        const own = certificate(["north.localhost"]);
        const wrong = certificate(["south.localhost"]);
        for (const [identity, trusts] of [
          [own, undefined],
          [wrong, wrong],
        ] as const) {
          const place = await stand(answer, identity);
          const file = path.join(at.folder, "trusted.pem");
          if (trusts) writeFileSync(file, trusts.cert);
          const extra = { SSL_CERT_FILE: trusts && file };
          const address = `https://north.localhost:${String(place.port)}`;
          await failed(at.run(["login", address], extra).ended, 2, "no_secure_connection");
          assert(place.seen.connections > 0);
          assert.equal(place.seen.requests, 0);
          await place.close();
        }
        const plain = await stand(answer);
        const address = `http://north.localhost:${String(plain.port)}`;
        await failed(at.run(["login", address]).ended, 2, "insecure_address");
        await failed(at.run(["api", "getHealth", "--url", address]).ended, 2, "insecure_address");
        assert.equal(plain.seen.connections, 0);
        await plain.close();
        for (const no of ["--insecure", "--no-verify", "-k"])
          await failed(at.run(["login", address, no]).ended, 2, "usage");
        // A link that leads somewhere else is not shown.
        const misleading = await between((request) =>
          request.url!.endsWith("/start")
            ? {
                link: `https://north.example.com/connect/${"ab".repeat(16)}`,
                ...{ code: "BXKR-PMTW", expires_in: 600, ask_again_in: 3 },
              }
            : undefined,
        );
        const misled = at.run(["login", misleading.url]);
        await failed(misled.ended, 2, "no_link");
        assert(!(await misled.ended).notes.includes("north.example.com"));
        await misleading.close();
        assert.equal(at.kept(), undefined);
      },
    },
    (check) => check(),
    6,
  );
  await running.stop();
}
