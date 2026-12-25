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

import { begin, enter, handOver, leave } from "./queue.ts";
import { first, onDemand, servers } from "./suites.ts";

// Runs the local checks: every suite but those on demand, or the suites named as arguments.
// Builds once, because no suite may rebuild apps/web/dist while another one serves it, and then
// runs suites side by side. What needs PostgreSQL first waits for its turn in the queue that all
// checkouts share.

const known = [...first, ...Object.keys(servers), ...Object.keys(onDemand)];
/** The journeys to run in a suite, when not all: test-instance-browser=team-browser,live */
const journeys = new Map<string, string[]>();
const chosen = process.argv.slice(2).map((argument) => {
  const [name = "", some] = argument.split("=");
  if (some) journeys.set(name, some.split(","));
  return name;
});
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

/**
 * Run recipes with their output in a file. After the time limit the whole suite ends. A place in
 * the queue passes to the suite, which may outlive this process.
 */
async function run(name: string, minutes: number, recipes = [name], place?: number) {
  if (stopping) return;
  const log = path.join(logs, `${name}.log`);
  const file = openSync(log, "w");
  const started = performance.now();
  // A group of its own, so that a signal reaches everything the suite started.
  const child = spawn("just", ["--no-deps", ...recipes], {
    detached: true,
    stdio: ["ignore", file, file],
    env: { ...process.env, ...(place && { SNOWBLOCKS_PLACE: String(place) }) },
  });
  closeSync(file);
  const group = child.pid;
  if (group) groups.add(group);
  if (group && place) handOver(place, group);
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
  if (place) leave(place);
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
    // Once for both, because building them takes away those from before.
    ...(waiting.some((name) => ["test-release", "test-app-update"].includes(name))
      ? ["release-files-newer"]
      : waiting.includes("test-machine-desktop")
        ? ["release-files-here"]
        : []),
  ];
  await run("build", 30, ["build-rust", "web-build", ...more]);
  finish();
}
const active = new Set<Promise<void>>();
function start(name: string, place?: number) {
  const suite = run(name, 10, [name, ...(journeys.get(name) ?? [])], place).then(
    () => void active.delete(suite),
  );
  active.add(suite);
}
/** Rebuilds the programs that the others run. Each is gone for a moment then, also if nothing changed. */
const alone = "test-launcher";
const places = new Map<number, string>();
for (const together of [
  waiting.filter((name) => name === alone),
  waiting.filter((name) => name !== alone),
]) {
  for (const name of together) {
    // A journey uses one or two, so a few need less than the suite.
    const some = journeys.get(name)?.length ?? Infinity;
    const needs = Math.min(needed[name]!, 2 * some);
    if (needs) places.set(enter(name, needs), name);
    else start(name);
  }
  while (places.size || active.size) {
    if (stopping) {
      for (const place of places.keys()) leave(place);
      places.clear();
      if (!active.size) break;
    }
    for (const place of begin([...places.keys()])) {
      start(places.get(place)!, place);
      places.delete(place);
    }
    // A suite of this run that ends makes room at once. Look now and then for those of others.
    await Promise.race([...active, ...(places.size ? [delay(1000)] : [])]);
  }
}
finish();
const now = state();
console.log(
  `${chosen.length ? chosen.join(", ") : "All local checks"} passed at ${tested}` +
    (now === tested ? "" : `, which changed meanwhile to ${now}`),
);
