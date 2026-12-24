import assert from "node:assert/strict";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { identify, isAlive, processes, type Owner } from "./postgres.ts";

// Proves how suites of several checkouts share the PostgreSQL servers of this computer. Each
// checkout here is a folder whose suites are stand-ins: they say that they run and wait to be told
// to end. They use queues of their own, and no PostgreSQL. This signals only its own children, and
// stand-ins that it has just recognized. It never signals a group or whatever matches a pattern.

const root = process.cwd();
const temp = realpathSync(mkdtempSync("/tmp/snowblocks-queue-test-"));
/** Hides the local instances of this computer, or a few of them would fail this for no reason. */
const tools = path.join(temp, "tools");
mkdirSync(tools);
const ps = execFileSync("which", ["ps"], { encoding: "utf8" }).trim();
writeFileSync(
  path.join(tools, "ps"),
  `#!/bin/sh
${ps} "$@" | awk '!/postgres -D .*\\/\\.data\\/postgres -k / || /${path.basename(temp)}/'
`,
  { mode: 0o700 },
);

async function until(what: string, holds: () => boolean) {
  for (let i = 0; !holds(); i++) {
    assert(i < 800, `This never happened: ${what}\n${runs.map((run) => run.output).join("\n")}`);
    await delay(25);
  }
}

const runs: Run[] = [];
/** One command in one checkout. */
class Run {
  output = "";
  readonly folder: string;
  readonly child: ChildProcess;
  readonly #standIns = new Map<string, Owner>();
  readonly closed: Promise<number | null>;
  constructor(folder: string, queue: string, args: string[]) {
    this.folder = folder;
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${tools}:${process.env.PATH!}`,
      SNOWBLOCKS_QUEUE: path.join(temp, queue),
    };
    delete env.SNOWBLOCKS_PLACE;
    const child = spawn("bun", args, { cwd: folder, env });
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding("utf8").on("data", (text: string) => (this.output += text));
    this.child = child;
    this.closed = once(child, "close").then(([code]) => code as number | null);
    runs.push(this);
  }
  #file = (name: string, state: string) => path.join(this.folder, `${name}.${state}`);
  runs = (name: string) => existsSync(this.#file(name, "runs"));
  end = (name: string) => writeFileSync(this.#file(name, "end"), "");
  started = async (name: string) => {
    await until(`${name} starts in ${this.folder}`, () => this.runs(name));
    const pid = Number(readFileSync(this.#file(name, "runs"), "utf8"));
    const owner = identify(processes(), pid);
    assert(owner, `${name} ended at once`);
    this.#standIns.set(name, owner);
  };
  /** Kill a stand-in whose run is gone, after making sure that its ID still means it. */
  kill = (name: string) => {
    const owner = this.#standIns.get(name);
    assert(owner && Number.isInteger(owner.pid) && owner.pid > 1);
    const same = processes().filter(
      ({ pid, command }) =>
        pid === owner.pid && command.endsWith(` ${path.join(this.folder, "suite.ts")} ${name}`),
    );
    assert(isAlive(owner, same), `Process ${String(owner.pid)} is not ${name} of this test`);
    process.kill(owner.pid, "SIGKILL");
  };
  says = (text: RegExp) => until(`it says ${String(text)}`, () => text.test(this.output));
}

/** A checkout with stand-ins for the suites. */
function checkout(queue: string, name: string) {
  const folder = path.join(temp, name);
  mkdirSync(folder);
  writeFileSync(
    path.join(folder, "suite.ts"),
    `import { existsSync, renameSync, writeFileSync } from "node:fs";
import { takeTurn } from ${JSON.stringify(path.join(root, "scripts/queue.ts"))};
const name = process.argv[2]!;
await takeTurn(name);
writeFileSync(name + ".pid", String(process.pid));
renameSync(name + ".pid", name + ".runs");
// It also ends when the test is over and its folder is gone.
while (existsSync(name + ".runs") && !existsSync(name + ".end")) await Bun.sleep(25);
`,
  );
  const suites = ["test-instance", "test-instance-browser", "test-instance-webkit", "test-remote"];
  writeFileSync(
    path.join(folder, "justfile"),
    ["build-rust", "web-build"].map((recipe) => `${recipe}:\n    true\n`).join("") +
      suites
        .map((suite) => `${suite}:\n    exec bun ${path.join(folder, "suite.ts")} ${suite}\n`)
        .join(""),
  );
  const git = (...args: string[]) => execFileSync("git", args, { cwd: folder });
  git("init", "--quiet");
  git("add", ".");
  const author = ["-c", "user.name=Test", "-c", "user.email=test@example.test"];
  git(...author, "-c", "commit.gpgsign=false", "commit", "--quiet", "--message=Stand-ins");
  return {
    folder,
    testAll: (...names: string[]) =>
      new Run(folder, queue, [path.join(root, "scripts/test-all.ts"), ...names]),
    alone: (name: string) => new Run(folder, queue, [path.join(folder, "suite.ts"), name]),
  };
}

/** Long enough for a suite to start if nothing held it back. */
const wouldHaveStarted = () => delay(2500);

/** 10 and 12 of 29 servers are taken, so what needs 10 or 11 more has to wait. */
async function waitsInOrder() {
  const [north, south, east] = [
    checkout("order", "north"),
    checkout("order", "south"),
    checkout("order", "east"),
  ];
  const first = north.testAll(
    "test-instance-browser",
    "test-instance-webkit",
    "test-instance",
    "test-remote",
  );
  await first.started("test-instance-browser");
  await first.started("test-instance-webkit");
  // Within one run a small suite fills the room that a large one cannot use.
  await first.started("test-remote");
  await first.says(
    /Waiting for PostgreSQL servers: test-instance \(11\)\. .*taken by test-instance-browser \(10\) in \S+north/,
  );
  first.end("test-remote");
  await first.says(/passed test-remote/);

  // Another checkout stands behind what waits already, and so does a suite started alone.
  const large = south.testAll("test-instance-browser");
  await large.says(/Waiting .*: test-instance-browser \(10\), behind test-instance in \S+north/);
  const small = east.alone("test-remote");
  await small.says(/Waiting .*: test-remote \(2\), behind test-instance in \S+north/);
  await wouldHaveStarted();
  assert(!large.runs("test-instance-browser") && !first.runs("test-instance"));
  assert(!small.runs("test-remote"), "A small suite overtook the large ones");

  first.end("test-instance-webkit");
  await first.started("test-instance");
  await wouldHaveStarted();
  assert(!large.runs("test-instance-browser"), "Two checkouts took more than there is");
  assert(!small.runs("test-remote"), "A small suite overtook a large one of another checkout");
  first.end("test-instance-browser");
  await large.started("test-instance-browser");
  await small.started("test-remote");

  first.end("test-instance");
  large.end("test-instance-browser");
  small.end("test-remote");
  for (const run of [first, large, small]) assert.equal(await run.closed, 0, run.output);
  // It waited for more than five seconds. Its time starts with its turn.
  const [, seconds] = /passed test-instance-browser in (\d+)s/.exec(large.output) ?? [];
  assert(Number(seconds) < 4, `Waiting counted towards the time of a suite\n${large.output}`);
}

/** Nothing cleans up after kill -9. What still runs keeps its place, and what ended does not. */
async function killedRuns() {
  const [west, center] = [checkout("killed", "west"), checkout("killed", "center")];
  const killed = west.testAll("test-instance-browser", "test-instance-webkit", "test-instance");
  await killed.started("test-instance-browser");
  await killed.started("test-instance-webkit");
  await killed.says(/Waiting .*: test-instance \(11\)/);
  const next = center.alone("test-instance-browser");
  await next.says(/Waiting /);
  killed.child.kill("SIGKILL");
  await wouldHaveStarted();
  assert(!next.runs("test-instance-browser"), "The suites of a killed run lost their places");
  for (const name of ["test-instance-browser", "test-instance-webkit"]) killed.kill(name);
  await next.started("test-instance-browser");
  next.child.kill("SIGKILL");

  const last = center.alone("test-instance-webkit");
  await last.started("test-instance-webkit");
  last.child.kill("SIGKILL");
}

/** Ctrl-C ends a run that still waits, and nobody stands behind it any more. */
async function interruptedWait() {
  const [port, starboard] = [checkout("interrupted", "port"), checkout("interrupted", "starboard")];
  const first = port.testAll("test-instance-browser", "test-instance-webkit");
  await first.started("test-instance-browser");
  await first.started("test-instance-webkit");
  const waiting = starboard.testAll("test-instance-browser");
  await waiting.says(/Waiting .*: test-instance-browser/);
  const small = starboard.alone("test-remote");
  await small.says(/Waiting .*: test-remote \(2\), behind test-instance-browser/);
  waiting.child.kill("SIGINT");
  assert.equal(await Promise.race([waiting.closed, delay(5000)]), 1, "It went on waiting");
  await small.started("test-remote");
  for (const name of ["test-instance-browser", "test-instance-webkit"]) first.end(name);
  small.end("test-remote");
  for (const run of [first, small]) assert.equal(await run.closed, 0, run.output);
}

/** A local instance counts for as long as its PostgreSQL runs, whoever started it. */
async function countsInstances() {
  const home = checkout("instances", "home");
  const data = path.join("/nowhere", path.basename(temp), ".data/postgres");
  const instance = spawn("bash", ["-c", `exec -a "postgres -D ${data} -k /tmp/x" sleep 60`]);
  try {
    const run = home.testAll("test-instance-browser", "test-instance-webkit", "test-instance");
    await run.says(
      new RegExp(
        `Waiting .*: test-instance .*local instance \\(1\\) in ${path.dirname(path.dirname(data))}`,
      ),
    );
    for (const name of ["test-instance-browser", "test-instance-webkit", "test-instance"])
      run.end(name);
    assert.equal(await run.closed, 0, run.output);
  } finally {
    instance.kill();
  }
}

try {
  // Each has a queue of its own. Let all finish, so that none is cut off halfway.
  const checks = [waitsInOrder(), killedRuns(), interruptedWait(), countsInstances()];
  for (const check of await Promise.allSettled(checks))
    if (check.status === "rejected") throw check.reason;
  console.log(
    "Queue checks passed. Waiting, order, killed and interrupted runs and local instances verified.",
  );
} finally {
  for (const { child, folder } of runs) {
    // Ends the stand-ins of a run that was killed or cut off.
    for (const name of [
      "test-instance",
      "test-instance-browser",
      "test-instance-webkit",
      "test-remote",
    ])
      writeFileSync(path.join(folder, `${name}.end`), "");
    // Does nothing to one that has ended. test-all passes it on to its suites.
    child.kill("SIGTERM");
  }
  // One that does not listen must not keep the others waiting.
  await Promise.race([Promise.all(runs.map((run) => run.closed)), delay(5000)]);
  for (const { child } of runs) child.kill("SIGKILL");
  await Promise.all(runs.map((run) => run.closed));
  rmSync(temp, { recursive: true, force: true });
}
