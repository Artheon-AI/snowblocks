import { Database } from "bun:sqlite";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import { availableParallelism, totalmem } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { begin, enter, handOver, leave } from "./queue.ts";
import { all, always, long, longMinutes, more, suites, type Suite } from "./suites.ts";

// Runs checks side by side, as soon as what they need is built, and reports every failure:
//   --check [JOURNEY…]   what each ticket needs, with the journeys that begin with these names
//   [NAME…]              everything but what only a few changes need, or the suites and journeys named
// What needs PostgreSQL first waits for its turn in the queue that all checkouts share.

const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }).trim();

const logs = path.resolve("target/test-all");
mkdirSync(logs, { recursive: true });
// One run at a time in a checkout, because all of them write the same programs, web client and logs.
// SQLite gives the lock back when this process ends for any reason.
const lock = new Database(path.join(logs, "lock"));
// Used at the end, or Bun throws it away before, and the lock with it.
process.on("exit", () => lock.close());
for (let told = false; ; told = true)
  try {
    lock.run("BEGIN EXCLUSIVE");
    break;
  } catch (error) {
    if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
    if (!told) console.log("Waiting for the run of checks that uses this checkout.");
    await delay(500);
  }

type Lane = "browser" | "other";
type Part = Suite & { command: string[]; after: string[]; lane?: Lane };
const listed = JSON.parse(
  execFileSync("node", ["apps/web/test/instance.mts", "--list"], { encoding: "utf8" }),
) as { name: string; browser: boolean; servers: number }[];
const journeys = new Map<string, Part>(
  listed.map(({ name, browser, servers }) => [
    name,
    {
      command: ["journey", name],
      after: ["build-rust", "web-build"],
      servers,
      lane: browser ? "browser" : "other",
    },
  ]),
);
/**
 * Tests run out of time on these when everything starts at once. A core of a rented server is one of
 * the two threads of a real one, and its browsers draw without a graphics card. So what compiles goes
 * first, then the suites that measure time, then the journeys, fewer at once.
 */
const small = process.platform === "linux" || totalmem() < 24 * 2 ** 30;
const timed = ["test-web", "test-browser", "test-database", "test-remote", "test-remote-webkit"];
const turn = (name: string) => (journeys.has(name) ? 2 : timed.includes(name) ? 1 : 0);
/** How many journeys run at once. Those without a browser mostly wait. */
const cores = availableParallelism() / (small ? 2 : 1);
const lanes: Record<Lane, number> = {
  browser: Math.max(2, Math.min(12, Math.floor(cores * 0.8))),
  other: Math.max(2, Math.min(10, Math.floor(cores * 0.7))),
};

const checking = process.argv[2] === "--check";
const named = process.argv.slice(checking ? 3 : 2);
const beginningWith = (start: string) =>
  [...journeys.keys()].filter((name) => name.startsWith(start));
const parts = new Map<string, Part>();
/** With everything it needs. */
function add(name: string) {
  const suite = suites[name];
  const part = suite ? { ...suite, command: [name] } : journeys.get(name);
  if (!part) throw new Error(`Nothing is called ${name}.`);
  const needs = name === "check-locked" ? [] : ["check-locked", ...(part.after ?? [])];
  needs.forEach(add);
  parts.set(name, { ...(long.includes(name) && { minutes: longMinutes }), ...part, after: needs });
}
const unknown: string[] = [];
if (checking) for (const name of [...always, ...beginningWith("sign-in")]) add(name);
else if (!named.length)
  for (const name of [...all, ...[...journeys.keys()].filter((other) => !long.includes(other))])
    add(name);
for (const name of named) {
  const found = !checking && suites[name] ? [name] : beginningWith(name);
  if (!found.length) unknown.push(name);
  found.forEach(add);
}
if (unknown.length) {
  const names = (list: Iterable<string>) => [...list].toSorted().join(", ");
  console.error(
    `Nothing ran. There is no journey ${checking ? "" : "or suite "}that begins with ${unknown.join(" or ")}.\n` +
      `The journeys: ${names(journeys.keys())}` +
      (checking ? "" : `\nThe suites: ${names(Object.keys(suites))}`),
  );
  process.exit(1);
}

const started = performance.now();
/** What is tested, and all of it, to notice when somebody edits meanwhile. */
const state = () => {
  const changes = git("status", "--porcelain");
  const commit = git("rev-parse", "HEAD") + (changes && " with changes");
  return { commit, all: commit + changes + git("diff", "HEAD") };
};
const tested = state();
/** A copy, because Cargo takes a program away for a moment when it builds. */
const programs = path.join(logs, "programs");
mkdirSync(path.join(programs, "examples"), { recursive: true });
function copyPrograms() {
  for (const name of ["snowblocks-server", "snowblocks", "snowblocks-dev", "examples/host"]) {
    const built = path.join("target/debug", name);
    const copy = path.join(programs, name);
    if (!existsSync(built)) {
      rmSync(copy, { force: true });
      continue;
    }
    // At once, because journeys may run while the host of the desktop app is built.
    copyFileSync(built, `${copy}.new`, constants.COPYFILE_FICLONE);
    renameSync(`${copy}.new`, copy);
  }
}

type Failure = { name: string; log: string; why: string };
const failed: Failure[] = [];
const passed = new Map<string, number>();
const skipped = new Map<string, string>();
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
  const others = readdirSync(logs).filter((file) => file.startsWith(start));
  for (const old of others.toSorted().slice(0, -5)) rmSync(path.join(logs, old));
  return kept;
}

/** The end, and where the first error is said, which a compiler repeats for each target. */
function excerpt(output: string) {
  const lines = output.split("\n");
  const cause = lines.findIndex((line) => /^error\b|\berror TS\d|^\s*FAIL\b/.test(line));
  if (cause < 0 || cause >= lines.length - 60) return lines.slice(-60).join("\n");
  return [...lines.slice(cause, cause + 30), "…", ...lines.slice(-30)].join("\n");
}

const say = (name: string) => `just ${parts.get(name)!.command.join(" ")}`;
/**
 * Run a recipe with its output in a file. After the time limit everything it started ends. A place
 * in the queue passes to the suite, which may outlive this process.
 */
async function runPart(name: string, { command, minutes = 10, unused }: Part, place?: number) {
  const log = path.join(logs, `${name}.log`);
  const file = openSync(log, "w");
  const begun = performance.now();
  // A group of its own, so that a signal reaches everything the suite started.
  const child = spawn("just", ["--no-deps", ...command], {
    detached: true,
    stdio: ["ignore", file, file],
    env: {
      // These run together. Left to themselves, each starts a worker per logical
      // processor and a change of access can run out of time behind the writers.
      ...(small && name === "test-database" && { NEXTEST_TEST_THREADS: String(lanes.other) }),
      ...(small && name === "test-browser" && { VITEST_MAX_WORKERS: String(lanes.browser) }),
      ...process.env,
      // Where copyPrograms looks, whatever the shell says.
      CARGO_TARGET_DIR: path.resolve("target"),
      SNOWBLOCKS_PROGRAMS: programs,
      ...(place && { SNOWBLOCKS_PLACE: String(place) }),
    },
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
  const seconds = Math.round((performance.now() - begun) / 1000);
  const output = readFileSync(log, "utf8").trimEnd();
  if (code === 0 && !late) {
    if (name === "build-rust" || name === "build-desktop-host") copyPrograms();
    passed.set(name, seconds);
    const spare = unused && output.split("\n").some((line) => unused.test(line));
    // All journeys together are too many lines to read.
    if (named.length || checking || !journeys.has(name))
      console.log(
        `passed ${name} in ${seconds}s` +
          (spare ? `, with warnings that just test-all refuses: ${log}` : ""),
      );
    return;
  }
  const why = late ? `stopped at its limit of ${minutes} minutes` : `failed after ${seconds}s`;
  // A suite that was interrupted explains nothing and must not push out one that does.
  const kept = stopping ? log : keep(name, log);
  failed.push({ name, log: kept, why });
  if (stopping) return;
  console.error(`\nFAILED ${name}: ${why}\n${excerpt(output)}\nAll of it: ${kept}\n`);
}

const waiting = new Map(parts);
const running = new Set<string>();
const active = new Set<Promise<void>>();
const busy: Record<Lane, number> = { browser: 0, other: 0 };
/** Those that stand in line for PostgreSQL. */
const places = new Map<number, string>();
function start(name: string, place?: number) {
  const part = parts.get(name)!;
  running.add(name);
  const run = runPart(name, part, place).then(() => {
    active.delete(run);
    running.delete(name);
    if (part.lane) busy[part.lane]--;
  });
  active.add(run);
}
function startReady() {
  for (const [name, part] of waiting) {
    const lost = part.after.find(
      (other) => skipped.has(other) || failed.some((f) => f.name === other),
    );
    if (lost) {
      skipped.set(name, skipped.get(lost) ?? lost);
      waiting.delete(name);
      continue;
    }
    if (!part.after.every((other) => passed.has(other))) continue;
    if (part.behind?.some((other) => waiting.has(other) || running.has(other))) continue;
    const unfinished = [...waiting.keys(), ...running, ...places.values()];
    if (small && unfinished.some((other) => turn(other) < turn(name))) continue;
    if (part.lane && busy[part.lane] >= lanes[part.lane]) continue;
    if (part.lane) busy[part.lane]++;
    waiting.delete(name);
    if (part.servers) places.set(enter(name, part.servers), name);
    else start(name);
  }
}
async function runAll() {
  while (waiting.size || places.size || active.size) {
    if (stopping) {
      waiting.clear();
      for (const place of places.keys()) leave(place);
      places.clear();
    } else {
      startReady();
      for (const place of begin([...places.keys()])) {
        start(places.get(place)!, place);
        places.delete(place);
      }
    }
    // A suite of this run that ends makes room at once. Look now and then for those of others.
    if (active.size || places.size)
      await Promise.race([...active, ...(places.size ? [delay(1000)] : [])]);
    else if (waiting.size) throw new Error(`Nothing can start: ${[...waiting.keys()].join(", ")}`);
  }
}
try {
  await runAll();
} catch (error) {
  // Nothing goes on alone.
  await Promise.all([...groups].map(stop));
  throw error;
}

/** The files that changed since main. */
function changed() {
  const lines = (...args: string[]) =>
    git(...args)
      .split("\n")
      .filter(Boolean);
  // A clone of one other branch has no main. What is not committed counts there too.
  const main = spawnSync("git", ["rev-parse", "--verify", "--quiet", "main"]).status === 0;
  return new Set([
    ...(main ? lines("log", "--format=", "--name-only", "--no-merges", "main..HEAD") : []),
    ...lines("diff", "--name-only", "HEAD"),
    ...lines("ls-files", "--others", "--exclude-standard"),
  ]);
}
const seconds = Math.round((performance.now() - started) / 1000);
if (!stopping && (checking || !named.length)) {
  const files = [...changed()];
  const needed = more.filter(([, where]) => files.some((file) => where.test(file)));
  if (needed.length)
    console.log(
      "This changed since main. Run its suites once before the pull request, and for a ticket only if its own files changed there:",
    );
  for (const [what, , names] of needed) console.log(`  ${what}: just test-all ${names}`);
}
if (!checking && !named.length) {
  const slowest = [...passed].toSorted(([, a], [, b]) => b - a).slice(0, 3);
  const count = [...passed.keys()].filter((name) => journeys.has(name)).length;
  console.log(
    `passed ${count} journeys. The slowest of all: ${slowest.map(([name, s]) => `${name} ${s}s`).join(", ")}`,
  );
}
const now = state();
const at = tested.commit;
const edited = now.all === tested.all ? "" : ". Files changed meanwhile, so run it again";
if (stopping) {
  console.error(`Interrupted. ${passed.size} of ${parts.size} had passed at ${at}`);
  process.exit(1);
}
if (failed.length) {
  console.error("Failed:");
  for (const { name, log } of failed) console.error(`  ${name}: ${log}\n    ${say(name)}`);
  for (const cause of new Set(skipped.values())) {
    const names = [...skipped].filter(([, other]) => other === cause).map(([name]) => name);
    const what = names.length > 20 ? `${names.length} others` : names.join(", ");
    console.error(`Did not run, because ${cause} failed: ${what}`);
  }
  // Many read only the last line.
  console.error(`FAILED ${failed.length} of ${parts.size} in ${seconds}s at ${at}${edited}`);
  process.exit(1);
}
console.log(`All ${parts.size} passed in ${seconds}s at ${at}${edited}`);
