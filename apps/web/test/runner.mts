import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Interrupting the instance checks must leave no database behind, and they must
// start only what they use. This drives the real runner.
function start(args: string[], env = process.env) {
  const child = spawn(process.execPath, [path.resolve("apps/web/test/instance.mts"), ...args], {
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
  execFileSync("ps", ["-Ao", "pgid=,command="], { encoding: "utf8" })
    .split("\n")
    .map((line) => line.trim());

async function interrupt(signal: NodeJS.Signals, servers: number) {
  const { group, closed, output } = start([]);
  const inGroup = (name = "") =>
    processes().filter((line) => line.startsWith(`${String(group)} `) && line.includes(name));
  for (let i = 0; inGroup("snowblocks-server").length < servers; i++) {
    assert(i < 300, "The journeys never started\n" + output());
    await delay(50);
  }
  // Enough time to create the databases, before any server uses them.
  if (!servers) await delay(600);
  // The runner passes the signal on, so each journey hears of it several times.
  for (const wait of [0, 20, 200]) {
    await delay(wait);
    try {
      process.kill(-group, signal);
    } catch {
      break;
    }
  }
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

// Let every check finish, so that none is cut off with a database still running.
const outcomes = await Promise.allSettled([refuseTwoBrowsers(), startNoBrowser(), interruptAll()]);
for (const outcome of outcomes) if (outcome.status === "rejected") throw outcome.reason;
console.log("Runner checks passed. Interruption, cleanup and browser use verified.");
