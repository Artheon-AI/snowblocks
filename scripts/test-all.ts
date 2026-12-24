import { execFileSync, spawn } from "node:child_process";
import {
  closeSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

// Runs the local checks: every suite but those on demand, or the suites named as arguments.
// Builds once, because no suite may rebuild apps/web/dist while another one serves it, and then
// runs suites side by side.

/** These write what the suites read, so they run first and alone. */
const first = ["verify", ...(process.platform === "darwin" ? ["desktop-check"] : [])];
/** The most PostgreSQL servers each suite was seen to hold at once. The longest come first. */
const servers: Record<string, number> = {
  "test-instance-browser": 10,
  "test-instance-webkit": 12,
  ...(process.platform === "darwin" && { "test-desktop": 6 }),
  "test-remote": 2,
  "test-remote-webkit": 2,
  "test-snowctl": 1,
  "test-launcher": 1,
  "check-queries": 1,
  "test-database": 1,
  "test-browser": 0,
};
/** Only when named. The browser suite includes the first two, the rest is about the checks. */
const onDemand: Record<string, number> = {
  "test-instance": 11,
  "test-rename": 2,
  "test-runner": 10,
  ...(process.platform === "darwin" && { "test-runner-desktop": 6 }),
};
/** macOS allows 32 at once (kern.sysv.shmmni). The rest is for whatever else runs here. */
const most = 29;

const known = [...first, ...Object.keys(servers), ...Object.keys(onDemand)];
const chosen = process.argv.slice(2);
const unknown = chosen.filter((name) => !known.includes(name));
if (unknown.length) {
  console.error(`There is no suite ${unknown.join(", ")}. Choose from ${known.join(", ")}.`);
  process.exit(1);
}
const wanted = (name: string) => !chosen.length || chosen.includes(name);

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();
const state = () => git("rev-parse", "HEAD") + (git("status", "--porcelain") && " with changes");
const tested = state();

const logs = path.resolve("target/test-all");
mkdirSync(logs, { recursive: true });
const failed: string[] = [];
const groups = new Set<number>();
let stopping = false;
function signalGroup(group: number, signal: NodeJS.Signals | 0) {
  try {
    return process.kill(-group, signal);
  } catch {
    return false; // It has ended.
  }
}
/** Suites clean up when they are asked to stop, so give them time before they are killed. */
async function stop(group: number) {
  signalGroup(group, "SIGTERM");
  for (let i = 0; i < 300 && signalGroup(group, 0); i++) await delay(100);
  signalGroup(group, "SIGKILL");
}
for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const)
  process.on(signal, () => {
    stopping = true;
    for (const group of groups) void stop(group);
  });

/** Give the log of a failure a name that no later run writes to. The newest five of a suite stay. */
function keep(name: string, log: string) {
  const start = `${name}.failed-`;
  const kept = path.join(logs, `${start}${new Date().toISOString().replaceAll(":", "-")}.log`);
  renameSync(log, kept);
  const all = readdirSync(logs).filter((file) => file.startsWith(start));
  for (const old of all.toSorted().slice(0, -5)) rmSync(path.join(logs, old));
  return kept;
}

/** Run recipes with their output in a file. After the time limit the whole suite ends. */
async function run(name: string, minutes: number, recipes = [name]) {
  if (stopping) return;
  const log = path.join(logs, `${name}.log`);
  const file = openSync(log, "w");
  const started = performance.now();
  // A group of its own, so that a signal reaches everything the suite started.
  const child = spawn("just", ["--no-deps", ...recipes], {
    detached: true,
    stdio: ["ignore", file, file],
  });
  closeSync(file);
  const group = child.pid;
  if (group) groups.add(group);
  let late = false;
  const limit = setTimeout(() => {
    late = true;
    if (group) void stop(group);
  }, minutes * 60_000);
  const code = await new Promise<number | null>((resolve) => {
    child.once("error", () => resolve(null));
    child.once("exit", resolve);
  });
  clearTimeout(limit);
  if (group) {
    // Whatever outlives its suite would disturb the next one.
    await stop(group);
    groups.delete(group);
  }
  const seconds = Math.round((performance.now() - started) / 1000);
  if (code === 0 && !late) return console.log(`passed ${name} in ${seconds}s`);
  failed.push(name);
  const why = late ? `stopped at its limit of ${minutes} minutes` : `failed after ${seconds}s`;
  const end = readFileSync(log, "utf8").trimEnd().split("\n").slice(-40).join("\n");
  // A suite that was interrupted explains nothing and must not push out one that does.
  const all = stopping ? log : keep(name, log);
  console.error(`FAILED ${name}: ${why}\n${end}\nAll of it: ${all}`);
}

function finish() {
  if (stopping) failed.push("interrupted");
  if (failed.length) {
    console.error(`Failed: ${failed.join(", ")}. Repeat with: just test-all NAME`);
    process.exit(1);
  }
}

for (const name of first.filter(wanted)) {
  await run(name, 30);
  finish();
}
const needed = { ...servers, ...onDemand };
const waiting = Object.keys(needed).filter((name) =>
  chosen.length ? chosen.includes(name) : name in servers,
);
if (waiting.length) {
  // A suite that compiles holds up every other one that calls cargo.
  const more = [
    ...(waiting.some((name) => name.endsWith("-desktop")) ? ["build-desktop-host"] : []),
    ...(waiting.includes("test-database") ? ["build-database-tests"] : []),
  ];
  await run("build", 30, ["build-rust", "web-build", ...more]);
  finish();
}
let held = 0;
await new Promise<void>((resolve) => {
  /** Start every suite whose servers fit beside those that run. */
  function next() {
    for (const name of [...waiting]) {
      const needs = needed[name]!;
      if (stopping || held + needs > most) continue;
      waiting.splice(waiting.indexOf(name), 1);
      held += needs;
      void run(name, 10).then(() => {
        held -= needs;
        next();
      });
    }
    if (!groups.size) resolve();
  }
  next();
});
finish();
const now = state();
console.log(
  `${chosen.length ? chosen.join(", ") : "All local checks"} passed at ${tested}` +
    (now === tested ? "" : `, which changed meanwhile to ${now}`),
);
