import { execFileSync, spawnSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";

import { identify, isAlive, processes } from "../postgres.ts";

// The services of a server that a check sets up on this Mac. They belong to whoever runs it, have
// a name of their own for each home, and are only ever addressed by that whole name.

const domain = `gui/${String(process.getuid?.())}`;
/** What starts the others ends first, then what people reach, and the database last. */
const services = ["update", "web", "snowblocks", "database", "logs"];
/** The run that made it is part of the name, so that another one knows when nobody needs it. */
const known = /^(snowblocks\.test\.(\d+)-\d([\da-z]+))\.(?:update|web|snowblocks|database|logs)$/;

let count = 0;
/** Another one each time. Short, because it becomes part of the path to a socket. */
export function ownName() {
  const self = identify(processes());
  if (!self) throw new Error("ps does not list this process.");
  if (count > 9) throw new Error("There is one digit for the servers of a run.");
  const started = (Date.parse(self.started) / 1000).toString(36);
  return `snowblocks.test.${String(self.pid)}-${String(count++)}${started}`;
}

/** Also in Node.js, which runs the journeys of the desktop app. */
const pause = () => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
const launchctl = (...args: string[]) => spawnSync("launchctl", args, { stdio: "ignore" }).status;
const knows = (target: string) => launchctl("print", target) === 0;
/** Stop all of them, and come back when their programs have ended. */
export function endServices(name: string) {
  for (const service of services) {
    const target = `${domain}/${name}.${service}`;
    if (!knows(target)) continue;
    if (service === "database") launchctl("kill", "SIGINT", target);
    launchctl("bootout", target);
    for (const end = performance.now() + 30_000; knows(target); pause())
      if (performance.now() > end) throw new Error(`${target} does not end.`);
  }
}

/** A run that was killed leaves its services. The next one ends them. */
export function endLeftOvers() {
  const running = processes();
  const listed = execFileSync("launchctl", ["list"], { encoding: "utf8" });
  const names = new Set<string>();
  for (const line of listed.split("\n")) {
    const [, name, pid, started] = known.exec(line.split("\t")[2] ?? "") ?? [];
    if (!name || !started) continue;
    const owner = { pid: Number(pid), started: "" };
    owner.started = new Date(Number.parseInt(started, 36) * 1000).toISOString();
    if (!isAlive(owner, running)) names.add(name);
  }
  for (const name of names) endServices(name);
}

/** What happens when its person logs in: launchd starts whatever is in this folder. */
export async function logIn(folder: string) {
  // It says nothing useful if there is nothing to start.
  launchctl("bootstrap", domain, folder);
  await delay(200);
}
