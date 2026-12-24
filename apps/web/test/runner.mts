import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { Postgres } from "../../../scripts/postgres.ts";
import { takeTurn } from "../../../scripts/queue.ts";

// Interrupting the checks must leave nothing behind, and the instance checks must
// start only what they use. This drives the real runners.
function start(args: string[], env = process.env, script = "instance.mts") {
  const child = spawn(process.execPath, [path.resolve("apps/web/test", script), ...args], {
    // A process group of its own, like a command started from a terminal.
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
    env,
  });
  let output = "";
  for (const stream of [child.stdout, child.stderr])
    stream.setEncoding("utf8").on("data", (text: string) => (output += text));
  const closed = once(child, "close").then(([code]) => code as number | null);
  return { group: child.pid!, closed, output: () => output };
}
const processes = () =>
  execFileSync("ps", ["-Awwo", "pgid=,command="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim());

const members = (group: number, name = "") =>
  processes().filter((line) => line.startsWith(`${String(group)} `) && line.includes(name));
/** Pressing Ctrl-C again must not end the cleanup halfway. */
async function repeat(signal: NodeJS.Signals, group: number) {
  for (const wait of [0, 20, 200]) {
    await delay(wait);
    try {
      process.kill(-group, signal);
    } catch {
      break;
    }
  }
}

async function interrupt(signal: NodeJS.Signals, servers: number) {
  const { group, closed, output } = start([]);
  const inGroup = (name = "") => members(group, name);
  for (let i = 0; inGroup("snowblocks-server").length < servers; i++) {
    assert(i < 300, "The journeys never started\n" + output());
    await delay(50);
  }
  // Enough time to create the databases, before any server uses them.
  if (!servers) await delay(600);
  // The runner passes the signal on, so each journey hears of it several times.
  await repeat(signal, group);
  assert.notEqual(await closed, 0);
  const databases = output().match(/\/tmp\/snowblocks-\w+/g) ?? [];
  assert(databases.length >= servers, "No journey said where its databases were\n" + output());
  const left = databases.filter(
    (socket) => existsSync(socket) || processes().some((line) => line.includes(socket)),
  );
  assert.deepEqual(left, [], `${signal} left databases behind`);
  assert.deepEqual(inGroup(), [], `${signal} left processes behind`);
}

async function refuseTwoBrowsers() {
  const both = start(["--browser", "--webkit"]);
  assert.notEqual(await both.closed, 0);
  assert.match(both.output(), /Choose --browser or --webkit/);
}
/** With no browser to start, a journey that uses none still passes. */
async function startNoBrowser() {
  const { closed, output } = start(["--browser", "--only=block-edits"], {
    ...process.env,
    PLAYWRIGHT_BROWSERS_PATH: "/nonexistent",
  });
  assert.equal(await closed, 0, output());
}
/** One at a time, since each starts several databases. */
async function interruptAll() {
  await interrupt("SIGINT", 0);
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) await interrupt(signal, 3);
}

/** Nothing can clean up after kill -9, so the next run does. It touches nobody else's databases. */
async function killedRun() {
  const running = Postgres.disposable();
  const unknown = mkdtempSync("/tmp/snowblocks-");
  const persistent = Postgres.local();
  try {
    running.start();
    const { group, closed, output } = start(["--only=live"]);
    let socket = "";
    for (let i = 0; !members(group, "snowblocks-server").length; i++) {
      assert(i < 300, "The journey never started\n" + output());
      await delay(50);
      socket = output().match(/\/tmp\/snowblocks-\w+/)?.[0] ?? "";
    }
    assert(existsSync(path.join(socket, "data/postmaster.pid")));
    process.kill(-group, "SIGKILL");
    await closed;
    // Its owner's ID may belong to another process by now.
    const reused = mkdtempSync("/tmp/snowblocks-");
    writeFileSync(
      path.join(reused, "disposable-owner"),
      JSON.stringify({ pid: process.pid, started: "Mon Dec 21 19:55:03 2020" }),
    );

    const next = start(["--browser", "--only=block-edits"]);
    assert.equal(await next.closed, 0, next.output());
    const left = [socket, reused].filter(
      (name) => existsSync(name) || processes().some((line) => line.includes(name)),
    );
    assert.deepEqual(left, [], "The next run left a killed run's databases behind");
    assert.equal(running.sql("SELECT 1"), "1");
    assert(existsSync(unknown), "A folder without an owner was removed");
    assert(existsSync(persistent.socket), "A persistent instance lost its socket");
  } finally {
    running.close();
    persistent.close();
    rmdirSync(unknown);
  }
}

type Desktop = { base: string; identifier: string; output: string };
const exists = (command: string, ...args: string[]) =>
  spawnSync(command, args, { stdio: "ignore" }).status === 0;
const credential = ({ identifier }: Desktop) =>
  exists("security", "find-generic-password", "-s", identifier);
const kept = ({ identifier }: Desktop) => path.join(homedir(), "Library/Caches", identifier);

/** Interrupt the desktop checks or the trial once `moment` has come. */
async function interruptDesktop(
  signal: NodeJS.Signals,
  moment: (run: Desktop) => boolean,
  args: string[] = [],
  env = process.env,
) {
  const { group, closed, output } = start(args, env, "desktop.mts");
  let run: Desktop | undefined;
  for (let i = 0; !run || !moment(run); i++) {
    assert(i < 600, "The moment never came\n" + output());
    await delay(50);
    const [, base, identifier] = output().match(/files in (\S+), profile (\S+)/) ?? [];
    if (base && identifier) run = { base, identifier, output: output() };
  }
  await repeat(signal, group);
  await closed;
  const { base } = run;
  const databases = output().match(/\/tmp\/snowblocks-\w+/g) ?? [];
  assert.equal(databases.length, 3);
  const left = [base, kept(run), ...databases].filter(
    (name) => existsSync(name) || processes().some((line) => line.includes(name)),
  );
  assert.deepEqual(left, [], `${signal} left files or processes behind\n${output()}`);
  assert.deepEqual(members(group), [], `${signal} left processes behind`);
  assert(!credential(run), `${signal} left a Keychain entry behind`);
}

async function interruptDesktopChecks() {
  await interruptDesktop("SIGINT", () => true);
  await interruptDesktop("SIGTERM", ({ base }) =>
    processes().some((line) => line.includes(base + "/config")),
  );
  await interruptDesktop("SIGHUP", credential);
}
/** The trial with a stand-in for the app, which keeps what the app would and shows no window. */
async function interruptTrial() {
  const target = mkdtempSync(path.join(tmpdir(), "snowblocks-stand-in-"));
  try {
    const { debugDir } = await import("./support.mts");
    mkdirSync(path.join(target, "debug"));
    symlinkSync(
      path.join(debugDir, "snowblocks-server"),
      path.join(target, "debug/snowblocks-server"),
    );
    const app = path.join(target, "debug/snowblocks-desktop");
    writeFileSync(
      app,
      `#!/bin/sh
name="ai.artheon.snowblocks.$SNOWBLOCKS_DESKTOP_PROFILE"
security add-generic-password -s "$name" -a synthetic -w synthetic
mkdir -p "$HOME/Library/Caches/$name"
while :; do sleep 1; done
`,
    );
    chmodSync(app, 0o700);
    const env = { ...process.env, CARGO_TARGET_DIR: target };
    for (const [signal, moment] of [
      ["SIGTERM", () => true],
      // Its files are there, and its browser is about to start.
      ["SIGHUP", ({ base }) => existsSync(path.join(base, "Snowblocks Trial.app"))],
      ["SIGINT", (run) => existsSync(kept(run)) && credential(run)],
    ] as [NodeJS.Signals, (run: Desktop) => boolean][])
      await interruptDesktop(signal, moment, ["--app", "--headless"], env);
  } finally {
    rmSync(target, { recursive: true, force: true });
  }
}

const desktop = process.argv.includes("--desktop");
await takeTurn(desktop ? "test-runner-desktop" : "test-runner");
// Let every check finish, so that none is cut off with a database still running.
const outcomes = await Promise.allSettled(
  desktop
    ? [interruptDesktopChecks(), interruptTrial()]
    : [refuseTwoBrowsers(), startNoBrowser(), interruptAll()],
);
if (!desktop) await killedRun();
for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
console.log(
  desktop
    ? "Runner checks passed. Interrupting the desktop checks and the trial leaves nothing behind."
    : "Runner checks passed. Interruption, cleanup, killed runs and browser use verified.",
);
