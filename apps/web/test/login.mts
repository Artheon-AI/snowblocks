// Signs in with the program that people install, against a real instance. The person who allows it
// has a browser session of their own, and the page they see is checked in terminals.mts.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer as createHttpServer, type RequestListener } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import path from "node:path";

import { namesItsPlace } from "./suggestions.mts";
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

type Problem = {
  error: string;
  message: string;
  next: string;
  /** Who is signed in there, when nobody answers. */
  signed_in?: { username: string };
};
type Env = Record<string, string | undefined>;
type Kept = {
  sign_ins: { address: string; username: string; token?: string }[];
  waiting: { address: string; secret: string; until: number }[];
};
type Ran = { code: number | null; output: string; notes: string };

const program = path.join(debugDir, "snowblocks");

/** One user of this machine, with settings of their own. */
function user(folder: string, settings: Env = {}) {
  mkdirSync(folder);
  const config = path.join(folder, "settings");
  const env = {
    ...process.env,
    // Never the keychain of whoever runs this. One case has a name of its own there.
    ...{ SNOWBLOCKS_CONFIG_DIR: config, SNOWBLOCKS_KEYCHAIN: "off" },
    ...{ SNOWBLOCKS_ON: undefined, SNOWBLOCKS_WORKSPACE: undefined, SSL_CERT_FILE: undefined },
    ...{ TERM: "xterm-256color", NO_COLOR: undefined, BROWSER: undefined },
    ...settings,
  };
  const secrets = new Set<string>();
  function remember() {
    const { sign_ins, waiting } = kept();
    for (const one of sign_ins) if (one.token) secrets.add(one.token);
    for (const one of waiting) secrets.add(one.secret);
  }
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
      // Whatever else it says, it never shows a session or what collects one, also not one that
      // it used up or replaced.
      remember();
      for (const secret of secrets) assert(!(output + notes).includes(secret), "It shows a secret");
      namesItsPlace(output);
      return { code: code as number | null, output, notes };
    });
    return {
      ended,
      stop: () => child.kill("SIGKILL"),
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
  const file = path.join(config, "sign-ins.json");
  const kept = () =>
    existsSync(file)
      ? (JSON.parse(readFileSync(file, "utf8")) as Kept)
      : { sign_ins: [], waiting: [] };
  /** With pipes, as another program would. The input stays open, and nobody ever writes to it. */
  const run = (args: string[], extra: Env = {}) => start(program, args, extra);
  return {
    ...{ file, kept, folder, config, run },
    /** Ask for a link, as an agent does. It ends at once and signs nobody in. */
    ask: async (address: string, extra: Env = {}) => {
      const { code, output, notes } = await run(["login", address], extra).ended;
      assert.equal(code, 0, output);
      assert.equal(notes, "");
      const asked = JSON.parse(output) as { link: string; code: string; next_command: string };
      const command = asked.next_command.split(" ");
      assert.deepEqual(command, [
        ...["snowblocks", "login", "--wait", address, "--code", asked.code],
      ]);
      return {
        ...asked,
        request: asked.link.split("/").pop()!,
        wait: (more: Env = {}) => run(command.slice(1), { ...extra, ...more }),
      };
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
  // Everyone who signs in from a terminal here, each in one case.
  database.sql(`INSERT INTO accounts (username, name, email, password_hash)
    SELECT person, person, person || '@example.com', a.password_hash
    FROM accounts a CROSS JOIN unnest(ARRAY['erin','finn','gwen','hana','ivan','jane','kate']) person
    WHERE a.username = 'alex'`);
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
      /** What they see in their browser. */
      blocks: async (name: string) => {
        const mine = await expect(await post(url, "workspaces", actor, cookie), 200);
        const { workspaces } = JSON.parse(mine) as {
          workspaces: { name: string; workspace_id: string; membership_id: string }[];
        };
        const { workspace_id, membership_id } = workspaces.find((one) => one.name === name)!;
        const workspace = { actor, workspace_id, membership_id };
        const seen = { workspace, seen: [] };
        const list = await post(url, `workspaces/${workspace_id}/blocks`, seen, cookie);
        const { blocks } = JSON.parse(await expect(list, 200)) as { blocks: { name: string }[] };
        return blocks.map(({ name }) => name);
      },
      /** Their sessions from a terminal. */
      terminals: async () =>
        (
          JSON.parse(await expect(await post(url, "sessions", actor, cookie), 200)) as Session[]
        ).filter(({ device }) => device.startsWith("CLI on ")),
      changePassword: async () => {
        const values = { current: workspacePassword, password: "one more unusual sentence" };
        const form = crypto.randomUUID().replaceAll("-", "");
        await expect(await post(url, "account/password", { actor, form, ...values }, cookie), 204);
      },
      end: async (session_id: string) => {
        await expect(await post(url, "sessions/revoke", { actor, session_id }, cookie), 204);
      },
    };
  }

  /** Passes everything on to the instance, unless `change` answers itself. */
  const between = (
    change: (request: Parameters<RequestListener>[0]) => object | "lost" | void,
    status = 200,
  ) =>
    stand((request, response) => {
      void (async () => {
        const body = Buffer.concat(await request.toArray());
        const changed = change(request);
        if (changed && changed !== "lost")
          return void response
            .writeHead(status, { "content-type": "application/json" })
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

  /** Sign in as this person from there. */
  async function enter(
    at: ReturnType<typeof user>,
    who: Awaited<ReturnType<typeof person>>,
    address: string,
    extra: Env = {},
  ) {
    const asked = await at.ask(address, extra);
    await who.allow(asked.request);
    const { code, output } = await asked.wait().ended;
    assert.equal(code, 0, output);
    return JSON.parse(output) as Record<string, string>;
  }

  /** The time of every login that waits there is over. */
  function over(at: ReturnType<typeof user>) {
    const kept = at.kept();
    for (const one of kept.waiting) one.until = Math.floor(Date.now() / 1000) - 60;
    writeFileSync(at.file, JSON.stringify(kept));
  }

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
        assert.deepEqual(at.kept().sign_ins, []);
        await alex.allow(request!);
        await login.says(/^ {2}\S*✓\S* Signed in as alex\r?$/m);
        login.input.end();
        const { code: exit, output } = await login.ended;
        assert.equal(exit, 0);
        assert(!output.includes("{"), "A person reads JSON");
        for (const line of output.split(/\r?\n/))
          assert(line === "" || line.includes("  ") || line.startsWith("^D"), line);
        assert.equal(statSync(at.config).mode & 0o777, 0o700);
        assert(readdirSync(at.config).includes("sign-ins.json"));
        for (const file of readdirSync(at.config))
          assert.equal(statSync(path.join(at.config, file)).mode & 0o777, 0o600, file);

        // What it does from now on, it does as Alex, and without an address.
        const { output: list, code: done } = await at.run(["api", "listWorkspaces"]).ended;
        assert.equal(done, 0, list);
        const { workspaces } = JSON.parse(list) as { workspaces: { name: string }[] };
        assert.deepEqual(workspaces.map(({ name }) => name).toSorted(), ["North", "South"]);
        const blocks = await at.run(["block", "list", "-w", "North"]).ended;
        assert.equal(blocks.code, 0, blocks.output);
        const { workspace } = JSON.parse(blocks.output) as { workspace: { role: string } };
        assert.equal(workspace.role, "owner");
        const added = await at.run(["block", "add", "Wiki", "wiki.example", "-w", "North"]).ended;
        assert.equal(added.code, 0, added.output);
        assert.deepEqual(await (await person("dev")).blocks("North"), ["Wiki"]);
        const [session, ...more] = await alex.terminals();
        assert(session && !more.length);
        const status = at.type(["status"], { NO_COLOR: "1" });
        await status.says(/^ {2}Signed in as alex\r?$/m);
        await status.says(new RegExp(`^ {2}Instance {2,}${url}\r?$`, "m"));
        await status.says(new RegExp(`^ {2}Session {2,}${session.device}\r?$`, "m"));
        await status.says(/^ {2}Kept in {2,}a file that only you can read\r?$/m);
        status.input.end();
        assert.equal((await status.ended).code, 0);
        await alex.end(session.id);
        const ended = await failed(at.run(["api", "listWorkspaces"]).ended, 1, "unauthorized");
        assert.match(ended.next, /snowblocks login/);
        await failed(at.run(["status"]).ended, 1, "unauthorized");
        // It is over there already, so all that is left is to forget it here.
        const out = await at.run(["logout"]).ended;
        assert.equal(out.code, 0, out.output);
        assert.equal((JSON.parse(out.output) as { session: string }).session, "had_ended");
        assert.deepEqual(at.kept().sign_ins, []);
      },

      async "an agent and its person"() {
        const cam = await person("cam");
        const at = someone("cam");
        const asked = await at.ask(url);
        assert.match(asked.link, /\/connect\/[0-9a-f]{32}$/);
        const seen = await expect(await cam.look(asked.request), 200);
        assert.equal((JSON.parse(seen) as { code: string }).code, asked.code);
        assert.equal(statSync(at.file).mode & 0o777, 0o600);
        assert.deepEqual(at.kept().sign_ins, []);
        // The shell of an agent gives up before its person answers. That loses nothing.
        const cut = asked.wait();
        await new Promise((resolve) => setTimeout(resolve, 1000));
        cut.stop();
        // It says what it waits for, because it can take minutes.
        const { notes, ...silent } = await cut.ended;
        assert.deepEqual(silent, { code: null, output: "" });
        assert(notes.includes(asked.code), notes);
        await cam.allow(asked.request);
        const signedIn = await asked.wait().ended;
        assert.equal(signedIn.code, 0, signedIn.output);
        assert.deepEqual(JSON.parse(signedIn.output), {
          ...{ address: url, instance_id, username: "cam", name: "cam" },
          ...{ kept_in: "file", file: at.file },
          where: { instance: { address: url, because: "option" } },
        });
        assert.deepEqual(at.kept().waiting, []);
        const again = await failed(asked.wait().ended, 2, "nothing_to_wait_for");
        assert.match(again.next, /snowblocks status/);

        const [session, ...more] = await cam.terminals();
        assert(session && !more.length);
        const { code, output } = await at.run(["status"]).ended;
        assert.equal(code, 0, output);
        const where = { instance: { address: url, because: "only" } };
        assert.partialDeepStrictEqual(JSON.parse(output), {
          ...{ address: url, instance_id, username: "cam", name: "cam" },
          ...{ session: session.device, kept_in: "file", file: at.file, where },
          instances: [{ address: url, instance_id, username: "cam", default: false }],
          // Cam has two, and nobody chose one yet.
          ...{ workspace: null, no_workspace: { error: "unclear_workspace" } },
        });

        // Signing in again ends the session before, and nothing else.
        const other = await cam.terminals();
        await enter(at, cam, url);
        const [now, ...rest] = await cam.terminals();
        assert(now && !rest.length && now.id !== other[0]!.id);
        assert.equal((await at.run(["api", "listSessions"]).ended).code, 0);

        const out = await at.run(["logout"]).ended;
        assert.equal(out.code, 0, out.output);
        assert.deepEqual(JSON.parse(out.output), {
          ...{ address: url, username: "cam", session: "ended", where },
        });
        assert.deepEqual(await cam.terminals(), []);
        assert.deepEqual(at.kept(), { sign_ins: [], waiting: [] });
        await failed(at.run(["status", "--on", url]).ended, 2, "not_signed_in");
        await failed(at.run(["logout", url]).ended, 2, "not_signed_in");
      },

      async "nobody allows it"() {
        const bea = await person("bea");
        const at = someone("bea");
        const refused = await at.ask(url);
        await bea.refuse(refused.request);
        const problem = await failed(refused.wait().ended, 1, "sign_in_refused");
        assert.match(problem.message, /chose not to allow it/);
        assert(problem.next.includes(`snowblocks login ${url}`), problem.next);
        await failed(refused.wait().ended, 2, "nothing_to_wait_for");

        const late = await at.ask(url);
        const waiting = late.wait();
        database.sql(
          `UPDATE terminal_requests SET expires_at = now()
           WHERE link_hash = sha256(convert_to('${late.request}', 'UTF8'))`,
        );
        await failed(waiting.ended, 1, "sign_in_expired");
        assert.deepEqual(at.kept(), { sign_ins: [], waiting: [] });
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

        // Allowed, and then the password changed in the same browser.
        const stale = await at.ask(url);
        await bea.allow(stale.request);
        await bea.changePassword();
        const gone = await failed(stale.wait().ended, 1, "sign_in_unknown");
        assert.match(gone.message, /password/);
        assert.deepEqual(await bea.terminals(), []);
      },

      async "the instance is busy"() {
        const at = someone("busy");
        const crowded = await between(
          (request) => (request.url!.endsWith("/start") ? { error: "rate_limited" } : undefined),
          429,
        );
        const problem = await failed(at.run(["login", crowded.url]).ended, 1, "rate_limited");
        assert.match(problem.message, /Too many terminals/);
        assert.match(problem.next, /Wait a minute/);
        await crowded.close();

        // It asks as often as it is told to.
        const [asked, pauses] = [[] as number[], [2, 4]];
        const slow = await between((request) => {
          if (!request.url!.endsWith("/collect")) return;
          asked.push(performance.now());
          const pause = pauses[asked.length - 1];
          return pause ? { status: "waiting", ask_again_in: pause } : undefined;
        });
        const alex = await person("alex");
        const login = await at.ask(slow.url);
        await alex.refuse(login.request);
        await failed(login.wait().ended, 1, "sign_in_refused");
        const gaps = asked.slice(1).map((time, i) => time - asked[i]!);
        assert(gaps.length === 2 && gaps[0]! > 1900 && gaps[1]! > 3900, gaps.join(" "));
        await slow.close();
      },

      async "two logins side by side"() {
        const [hana, ivan] = [await person("hana"), await person("ivan")];
        const at = someone("shared");
        type Waits = { waiting: { code: string; next_command: string }[]; next_command: string };
        const status = async () => (await at.run(["status"]).ended).output;
        // Two agents of one user ask at the same address. Each goes on with its own.
        const [first, second] = [await at.ask(url), await at.ask(url)];
        const both = await failed(at.run(["login", "--wait"]).ended, 2, "unclear_login");
        for (const { code } of [first, second]) assert(JSON.stringify(both).includes(code));
        await ivan.allow(second.request);
        await hana.allow(first.request);
        const mine = await first.wait().ended;
        assert.equal((JSON.parse(mine.output) as { username: string }).username, "hana");
        const { waiting } = JSON.parse(await status()) as Waits;
        assert.deepEqual(
          waiting.map(({ code }) => code),
          [second.code],
        );
        const theirs = await second.wait().ended;
        assert.equal((JSON.parse(theirs.output) as { username: string }).username, "ivan");

        // Two processes wait for the same one. One of them signs in, and the session stays.
        const twice = await at.ask(url);
        const waits = [twice.wait(), twice.wait()];
        await Promise.all(waits.map((one) => one.says(new RegExp(twice.code))));
        await ivan.allow(twice.request);
        const codes = (await Promise.all(waits.map(({ ended }) => ended))).map(({ code }) => code);
        assert.deepEqual(new Set(codes), new Set([0, 2]));
        assert.equal((await at.run(["account", "show"]).ended).code, 0);

        // Whoever signs out does not get a session back from one that still waits.
        const late = await at.ask(url);
        const goesOn = late.wait();
        await goesOn.says(new RegExp(late.code));
        assert.equal((await at.run(["logout"]).ended).code, 0);
        await ivan.allow(late.request);
        await failed(goesOn.ended, 2, "nothing_to_wait_for");
        assert.deepEqual(at.kept(), { sign_ins: [], waiting: [] });
        assert.deepEqual(await ivan.terminals(), []);

        // Someone who only knows that nobody is signed in finds the one that waits.
        const forgotten = await at.ask(url);
        const nobody = await at.run(["status"]).ended;
        assert.equal(nobody.code, 2);
        assert.equal((JSON.parse(nobody.output) as Waits).next_command, forgotten.next_command);
        const start = await at.run([]).ended;
        assert.equal((JSON.parse(start.output) as Waits).next_command, forgotten.next_command);
        // Whoever asks about one instance is not sent to another one, where the last login waits.
        const place = await between(() => undefined);
        const other = await at.ask(place.url);
        const about = async (address: string, ...args: string[]) => {
          const { output } = await at.run([...args, "--on", address]).ended;
          const { waiting = [], next_command } = JSON.parse(output) as Partial<Waits>;
          return [waiting.map(({ code }) => code), next_command];
        };
        for (const args of [["status"], []])
          assert.deepEqual(await about(url, ...args), [[forgotten.code], forgotten.next_command]);
        await ivan.allow(forgotten.request);
        assert.equal((await forgotten.wait().ended).code, 0);
        assert.deepEqual(await about(url, "status"), [[], undefined]);
        assert.deepEqual(await about(place.url, "status"), [[other.code], other.next_command]);
        await place.close();
      },

      async "something else answers"() {
        const at = someone("odd");
        // None of them is a sign-in, and none may keep a terminal waiting without an end.
        const odd = [
          {},
          { status: "allowed", username: "alex" },
          { status: "allowed", username: "alex", instance_id: "another", token: "ab".repeat(16) },
          { username: "alex", instance_id, token: "ab".repeat(16) },
          { status: "waiting", ask_again_in: 1 },
        ];
        for (const answer of odd) {
          const place = await between((request) =>
            request.url!.endsWith("/collect") ? answer : undefined,
          );
          const login = await at.ask(place.url);
          over(at);
          await failed(login.wait().ended, 2, "no_answer");
          assert.deepEqual(at.kept().sign_ins, []);
          await place.close();
        }
        // One without a session does not replace the one that works.
        const jane = await person("jane");
        let empty = false;
        const place = await between((request) =>
          empty && request.url!.endsWith("/collect")
            ? { status: "allowed", username: "jane", instance_id, token: "" }
            : undefined,
        );
        await enter(at, jane, place.url);
        const { sign_ins } = at.kept();
        empty = true;
        const again = await at.ask(place.url);
        over(at);
        const none = await failed(again.wait().ended, 2, "no_answer");
        assert.doesNotMatch(none.message, /nobody is signed in/);
        assert.deepEqual(at.kept().sign_ins, sign_ins);
        assert.equal((await at.run(["api", "listSessions"]).ended).code, 0);
        await place.close();
      },

      async "the answer with the session is lost"() {
        const erin = await person("erin");
        const at = someone("erin");
        let lose = true;
        const lossy = await between((request) => {
          if (lose && request.url!.endsWith("/collect")) {
            lose = false;
            return "lost";
          }
        });
        const login = await at.ask(lossy.url);
        await erin.allow(login.request);
        await failed(login.wait().ended, 1, "sign_in_used");
        assert.deepEqual(await erin.terminals(), []);
        assert.deepEqual(at.kept(), { sign_ins: [], waiting: [] });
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
        await enter(at, dev, place.url);
        // Two addresses have a session each. Nobody guesses which one is meant.
        await enter(at, dev, url);
        assert.equal((await dev.terminals()).length, 2);
        const where = async (...more: string[]) =>
          (JSON.parse((await at.run(["status", ...more]).ended).output) as { address: string })
            .address;
        await failed(at.run(["api", "listSessions"]).ended, 2, "unclear_instance");
        assert.equal(await where("--on", url), url);
        assert.equal(await where("--on", place.url), place.url);
        const waiting = await at.ask(place.url);
        other = true;
        const here = ["--on", place.url];
        await failed(at.run(["api", "listSessions", ...here]).ended, 2, "other_instance");
        await failed(waiting.wait().ended, 2, "other_instance");
        const out = await failed(at.run(["logout", place.url]).ended, 2, "session_may_be_open");
        assert.match(out.message, /[Aa]nother instance/);
        assert(shown.length > 2 && shown.every(([, one]) => one === "nobody"), shown.join());
        assert.deepEqual([...new Set(shown.map(([path]) => path))].sort(), [
          "/api/health",
          "/api/readiness",
        ]);
        assert.deepEqual(
          at.kept().sign_ins.map(({ address }) => address),
          [url],
        );
        assert.equal((await at.run(["api", "listSessions"]).ended).code, 0);
        await place.close();
      },

      async "nobody has an account there yet"() {
        const at = someone("early");
        const place = await between((request) =>
          request.url === "/api/readiness"
            ? { status: "setup_required", instance_id: crypto.randomUUID() }
            : undefined,
        );
        const none = await failed(at.run(["login", place.url]).ended, 2, "no_account_yet");
        assert.match(none.next, /first account in a browser[^]*server setup-code/);
        assert.deepEqual(at.kept().waiting, []);
        await place.close();
      },

      async "signing out while nobody answers"() {
        const finn = await person("finn");
        const at = someone("finn");
        const place = await between(() => undefined);
        await enter(at, finn, place.url);
        await place.close();
        const status = await failed(at.run(["status"]).ended, 2, "no_instance");
        assert.equal(status.signed_in?.username, "finn");
        const signedIn = at.kept().sign_ins[0]!;
        const out = await failed(at.run(["logout"]).ended, 2, "session_may_be_open");
        assert.match(out.message, /Nothing is kept here/);
        assert.match(out.next, /Settings/);
        assert.deepEqual(at.kept().sign_ins, []);
        assert.equal((await finn.terminals()).length, 1);
        // One in a keychain that nobody can open stays there.
        const file = path.join(at.config, "sign-ins.json");
        const entry = `${place.url} 01234567`;
        const { token: _, ...locked } = { ...signedIn, keychain: entry };
        writeFileSync(file, JSON.stringify({ sign_ins: [locked] }));
        const left = await failed(at.run(["logout"]).ended, 2, "session_may_be_open");
        assert.doesNotMatch(left.message, /Nothing is kept here/);
        assert(left.message.includes(entry), left.message);
        assert.match(left.message, /keychain|keyring/);
      },

      async "signing out while the session is on its way"() {
        const kate = await person("kate");
        const at = someone("kate");
        let lose = false;
        const place = await between((request) => {
          // What logout does here, after the terminal asked and before it has the answer.
          if (request.url!.endsWith("/collect"))
            writeFileSync(at.file, JSON.stringify({ sign_ins: [], waiting: [] }));
          if (lose && request.url!.endsWith("/revoke")) return "lost";
        });
        const collected = async () => {
          const asked = await at.ask(place.url);
          await kate.allow(asked.request);
          return asked.wait().ended;
        };
        await failed(collected(), 2, "nothing_to_wait_for");
        assert.deepEqual(await kate.terminals(), []);
        // Nobody knows whether it ended, and the person has to hear of it.
        lose = true;
        const open = await failed(collected(), 2, "session_may_be_open");
        assert(open.message.includes(place.url), open.message);
        assert.match(open.next, /Settings/);
        assert.deepEqual(at.kept().sign_ins, []);

        // The keychain is closed when a new sign-in takes the place of one there.
        const entry = `${place.url} 01234567`;
        const locked = { address: place.url, instance_id, username: "kate", keychain: entry };
        await place.close();
        const next = await at.ask(url);
        const kept = { ...at.kept(), sign_ins: [{ ...locked, address: url }] };
        writeFileSync(at.file, JSON.stringify(kept));
        await kate.allow(next.request);
        const { output } = await next.wait().ended;
        assert.partialDeepStrictEqual(JSON.parse(output), {
          ...{ username: "kate", earlier_session: "may_be_open", left_in_keychain: entry },
        });
      },

      async "in the keychain"() {
        const gwen = await person("gwen");
        const at = someone("gwen");
        const service = `snowblocks-test-${String(process.pid)}`;
        const entries = (command: string) =>
          spawnSync("security", [command, "-s", service], { stdio: "ignore" }).status === 0;
        // Without a session bus there is no keychain on Linux, as on a server.
        const own = {
          SNOWBLOCKS_KEYCHAIN: service,
          ...{ DBUS_SESSION_BUS_ADDRESS: undefined, DISPLAY: undefined },
        };
        try {
          const first = await enter(at, gwen, url, own);
          const status = JSON.parse((await at.run(["status"], own).ended).output) as typeof first;
          if (process.platform !== "darwin") {
            assert.equal(status.kept_in, "file");
            assert(at.kept().sign_ins[0]!.token);
            return;
          }
          assert.equal(status.kept_in, "keychain");
          assert(!("file" in status));
          assert.equal(at.kept().sign_ins[0]!.token, undefined);
          assert(entries("find-generic-password"));
          // The next one replaces it, also there.
          await enter(at, gwen, url, own);
          assert.equal((await gwen.terminals()).length, 1);
          assert.equal((await at.run(["logout"], own).ended).code, 0);
          assert(!entries("find-generic-password"), "A session stays in the keychain");
          assert.deepEqual(await gwen.terminals(), []);
        } finally {
          while (process.platform === "darwin" && entries("delete-generic-password"));
        }
      },

      async "through an HTTPS proxy"() {
        const guest = await person("guest");
        const proxy = await startHttpsProxy({ "north.localhost": url }, { port: publicPort });
        const trusted = path.join(users, "proxy.pem");
        writeFileSync(trusted, proxy.certificate);
        const at = someone("guest", { SSL_CERT_FILE: trusted });
        const login = at.type(["login", publicOrigin]);
        const [, address, request] = await login.says(link);
        assert(address!.startsWith(publicOrigin + "/connect/"), address);
        await login.says(/Open this link on any device:/);
        await guest.allow(request!);
        await login.says(/Signed in as guest/);
        login.input.end();
        assert.equal((await login.ended).code, 0);
        assert.equal(at.kept().sign_ins[0]?.address, publicOrigin);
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
        await failed(at.run(["api", "getHealth", "--on", address]).ended, 2, "insecure_address");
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
        assert.deepEqual(at.kept(), { sign_ins: [], waiting: [] });
      },
    },
    (check) => check(),
    6,
  );
  await running.stop();
}
