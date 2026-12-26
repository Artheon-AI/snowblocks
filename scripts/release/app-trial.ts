import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Runs the real desktop app of a Mac, from wherever it lies, in a profile of its own with two
// instances that are only here. It is signed in to both, with sessions in the real Keychain. The
// app starts without a window on screen, and nothing of it stays.

const bundle = "ai.artheon.snowblocks";
const quiet = (command: string, ...args: string[]) =>
  spawnSync(command, args, { encoding: "utf8" });

/** Somebody's request to an instance: which version of the app came, and with which session. */
export type Visit = { version: string; session: string };

/** An instance as far as an app looks that has just started. */
async function standIn() {
  const levels = readFileSync("crates/local/src/levels.rs", "utf8");
  const level = Number(/API_LEVEL: u32 = (\d+)/.exec(levels)![1]);
  const id = `0f1c3a52-6f5e-4c38-9f43-${randomBytes(6).toString("hex")}`;
  const answers: Record<string, unknown> = {
    health: { status: "ok", api_level: level, oldest_client_level: 1 },
    readiness: {
      ...{ status: "signed_in", instance_id: id, account_id: id },
      ...{ username: "nora", name: "Nora" },
    },
    workspaces: { can_create: false, workspaces: [] },
  };
  const visits: Visit[] = [];
  const server = createServer((request, response) => {
    const { authorization = "", "user-agent": agent = "" } = request.headers;
    const version = /^Snowblocks\/(\S+)/.exec(agent)?.[1] ?? agent;
    if (authorization) visits.push({ version, session: authorization.replace("Bearer ", "") });
    const answer = answers[request.url!.split("/").at(-1)!];
    response.writeHead(answer ? 200 : 404, { "content-type": "application/json" });
    response.end(JSON.stringify(answer ?? { error: "not_found" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  return { id, address, visits, session: randomBytes(32).toString("hex"), server };
}

/** Wait until this gives something. */
export async function until<T>(what: string, look: () => T | undefined | false, seconds = 40) {
  for (const end = performance.now() + seconds * 1000; ; await delay(100)) {
    const found = look();
    if (found) return found;
    if (performance.now() > end) throw new Error(`It took too long: ${what}`);
  }
}

export async function appTrial(temp: string) {
  const profile = `update${randomBytes(4).toString("hex")}`;
  const identifier = `${bundle}.${profile}`;
  const library = path.join(homedir(), "Library");
  const settings = path.join(library, "Application Support", identifier);
  const updates = path.join(settings, "updates");
  const saved = path.join(settings, "connections.json");
  const instances = await Promise.all([standIn(), standIn()]);
  // The one on screen does not answer. The app then asks all others, each with its own session.
  const away = { address: "http://127.0.0.1:9", id: "0f1c3a52-6f5e-4c38-9f43-000000000000" };
  const connections = [away, ...instances].map(({ id, address }) => ({
    ...{ id: randomBytes(16).toString("hex"), address, instance: id },
  }));
  mkdirSync(settings, { recursive: true });
  writeFileSync(saved, JSON.stringify({ connections, current: connections[0]!.id }));
  const started = new Set<string>();
  let runs = 0;

  /** The processes of the app at this place. Its path is only in ours. */
  const at = (app: string) =>
    quiet("ps", "-Awwo", "pid=,command=")
      .stdout.split("\n")
      .filter((line) => line.includes(path.join(app, "Contents/MacOS")))
      .map((line) => Number.parseInt(line, 10));

  /** Start the app that lies there, with the releases at this address. */
  async function start(app: string, releases: string, first = false) {
    runs += 1;
    started.add(app);
    const log = path.join(temp, `app-${String(runs)}.log`);
    const input = path.join(temp, "input");
    // The first version makes the entries itself, as when somebody signs in. macOS then lets no
    // other program read them without a question, and nobody is here to answer one.
    const sessions = Object.fromEntries(
      instances.map(({ id, address, session }) => [`${id}@${address}`, session]),
    );
    writeFileSync(input, first ? JSON.stringify({ sessions }) : "");
    const before = at(app);
    const settings = {
      SNOWBLOCKS_DESKTOP_PROFILE: profile,
      SNOWBLOCKS_DESKTOP_BROWSER: "/usr/bin/true",
      SNOWBLOCKS_DESKTOP_HIDDEN: "1",
      SNOWBLOCKS_RELEASES: releases,
      NO_COLOR: "1",
    };
    const env = Object.entries(settings).flatMap(([name, value]) => ["--env", `${name}=${value}`]);
    const files = ["--stdin", input, "--stdout", log, "--stderr", log];
    const more = first ? ["--args", "--take-over"] : [];
    execFileSync("open", ["-g", "-j", "-n", ...env, ...files, app, ...more], {
      // It passes on what it has, and a checkout has settings that lead the app to its own instance.
      env: { HOME: homedir(), PATH: "/usr/bin:/bin" } as unknown as NodeJS.ProcessEnv,
    });
    const pid = await until("The app does not start", () =>
      at(app).find((pid) => !before.includes(pid)),
    );
    const said = () => (existsSync(log) ? readFileSync(log, "utf8") : "");
    const seen = instances.map(({ visits }) => visits.length);
    return {
      pid,
      said,
      says: (text: RegExp) =>
        until(`The app does not say ${String(text)}`, () => text.test(said())).catch((error) => {
          throw new Error(`${(error as Error).message}\n${said()}`);
        }),
      /** Which version came to both instances, once it did with the session for each. */
      async comes() {
        const versions = instances.map(async ({ visits, session }, i) => {
          const visit = await until("The app does not come", () => visits[seen[i]!]).catch(
            (error) => {
              throw new Error(`${(error as Error).message}\n${said()}`);
            },
          );
          assert.equal(visit.session, session, "It came with another session");
          return visit.version;
        });
        const [version, other] = await Promise.all(versions);
        assert.equal(version, other);
        return version;
      },
      async quit() {
        process.kill(pid, "SIGTERM");
        await until("The app does not end", () => !at(app).includes(pid));
      },
    };
  }

  const known = () =>
    (JSON.parse(readFileSync(saved, "utf8")) as { connections: unknown[] }).connections;

  function cleanUp() {
    for (const app of started)
      for (const pid of at(app))
        try {
          process.kill(pid, "SIGKILL");
        } catch {
          // It has just ended.
        }
    for (const { server } of instances) {
      server.closeAllConnections();
      server.close();
    }
    const register =
      "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";
    for (const app of started) quiet(register, "-u", app);
    while (quiet("security", "delete-generic-password", "-s", identifier).status === 0);
    const id = createHash("sha256").update(identifier).digest("hex").slice(0, 32);
    const uuid = id.replace(/^(.{8})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-");
    for (const name of ["Application Support", "Caches", "WebKit", "HTTPStorages", "Logs"])
      rmSync(path.join(library, name, identifier), { recursive: true, force: true });
    rmSync(path.join(library, "WebKit", bundle, "WebsiteDataStore", uuid), {
      ...{ recursive: true, force: true },
    });
  }
  return { start, updates, known, connections, cleanUp };
}
