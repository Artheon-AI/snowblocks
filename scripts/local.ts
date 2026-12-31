import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { identify, isAlive, processes, type Owner } from "./postgres.ts";

// The local instance of the checkout in the current folder: what runs, and starting over.

const data = ".data/postgres";
const files = ".data/files";
/** A file for each supervisor, with the groups of processes it started. */
const recorded = ".data/running";
type Running = { supervisor: Owner; groups: Owner[] };
/** Lies in the database, so that it lives exactly as long as the data. checkout.rs reads it too. */
const realMark = path.join(data, "real-instance");

/** Settings of an instance that people work with. The seed has the same list, in checkout.rs. */
const realSetting = () =>
  ["SNOWBLOCKS_DATABASE_SOCKET", "SNOWBLOCKS_PUBLIC_ORIGIN", "SNOWBLOCKS_FILES"].find(
    (name) => process.env[name],
  );

export function onlyForDevelopment() {
  const name = realSetting();
  if (name) throw new Error(`${name} is set, so this may be a real instance. Nothing was deleted.`);
  if (existsSync(realMark))
    throw new Error(
      `This database was used with a public address, so it may be a real instance. Nothing was deleted. If nobody needs its data, delete ${realMark} first.`,
    );
}

/** Remember that people may work with this data, also when it is started without the setting. */
export function markIfReal() {
  if (realSetting() && existsSync(data)) writeFileSync(realMark, "");
}

/** Line 1 of the file that PostgreSQL keeps while it runs. A crash leaves it behind. */
function databaseProcess() {
  const file = path.join(data, "postmaster.pid");
  return existsSync(file) ? Number(readFileSync(file, "utf8").split("\n")[0]) : 0;
}

export function onlyWhileStopped() {
  const pid = databaseProcess();
  let runs = pid > 1;
  try {
    if (runs) process.kill(pid, 0);
  } catch {
    runs = false;
  }
  if (runs)
    throw new Error(
      "The database is running. Stop just dev first, with just stop. Nothing was deleted.",
    );
}

function inCheckout(folder: string) {
  if (lstatSync(folder, { throwIfNoEntry: false })?.isSymbolicLink())
    throw new Error(`${folder} leads out of this checkout. Nothing was deleted.`);
}

/** Only an instance that uses this checkout's own database gets its files too. */
export function localFiles() {
  inCheckout(".data");
  inCheckout(files);
  mkdirSync(files, { recursive: true, mode: 0o700 });
  return path.resolve(files);
}

/** Check both paths before removing either one. */
export function deleteDatabase() {
  onlyForDevelopment();
  onlyWhileStopped();
  inCheckout(".data");
  inCheckout(data);
  inCheckout(files);
  for (const folder of [data, files]) if (existsSync(folder)) rmSync(folder, { recursive: true });
}

const fileOf = (pid: number) => path.join(recorded, `${String(pid)}.json`);

/** For `just stop`, also after this process was killed. */
export function remember(groups: number[]) {
  const running = processes();
  const supervisor = identify(running);
  if (!supervisor) throw new Error("ps does not list this process.");
  const found = groups.flatMap((pid) => identify(running, pid) ?? []);
  mkdirSync(recorded, { recursive: true });
  writeFileSync(
    fileOf(process.pid),
    JSON.stringify({ supervisor, groups: found } satisfies Running),
  );
}
/** Whether another start of this checkout still runs, also one that is only compiling. */
export function startsAlready() {
  const running = processes();
  return (existsSync(recorded) ? readdirSync(recorded) : [])
    .map((name) => JSON.parse(readFileSync(path.join(recorded, name), "utf8")) as Running)
    .some(({ supervisor }) => supervisor.pid !== process.pid && isAlive(supervisor, running));
}
export const forget = () => rmSync(fileOf(process.pid), { force: true });

/** Signal only a process that is still the recorded one. */
function signal(owner: Owner, name: NodeJS.Signals, group = false) {
  if (!Number.isInteger(owner.pid) || owner.pid <= 1 || !isAlive(owner, processes())) return;
  try {
    process.kill(group ? -owner.pid : owner.pid, name);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}
async function ends(owner: Owner) {
  for (let i = 0; i < 100; i++) {
    if (!isAlive(owner, processes())) return true;
    await delay(100);
  }
  return false;
}

/** Stop what runs in this checkout. Says whether anything did. */
export async function stopLocal() {
  let stopped = false;
  // A server that was restarted alone has a supervisor beside the one of the web client.
  for (const name of existsSync(recorded) ? readdirSync(recorded) : []) {
    const file = path.join(recorded, name);
    const { supervisor, groups } = JSON.parse(readFileSync(file, "utf8")) as Running;
    // It stops everything else by itself, unless it was killed.
    stopped ||= isAlive(supervisor, processes());
    signal(supervisor, "SIGTERM");
    if (!(await ends(supervisor)))
      throw new Error(`Process ${String(supervisor.pid)} did not stop.`);
    for (const group of groups) {
      stopped ||= isAlive(group, processes());
      signal(group, "SIGTERM", true);
      if (!(await ends(group))) signal(group, "SIGKILL", true);
    }
    rmSync(file, { force: true });
  }
  // PostgreSQL has a group of its own.
  const running = processes();
  const database = identify(running, databaseProcess());
  const command = running.find(({ pid }) => pid === database?.pid)?.command;
  if (database && command?.includes(` -D ${path.resolve(data)} `)) {
    stopped = true;
    // The fast way, which waits for no client and loses nothing.
    signal(database, "SIGINT");
    if (!(await ends(database))) throw new Error("PostgreSQL did not stop.");
  }
  return stopped;
}

if (import.meta.main) {
  try {
    const [task] = process.argv.slice(2);
    if (task === "reset") {
      deleteDatabase();
      console.log(
        "Development database and files deleted. just fresh starts with a seeded one, and just dev with an empty one for just setup-code.",
      );
    } else if (task === "stop") {
      console.log((await stopLocal()) ? "Stopped." : "Nothing runs in this checkout.");
    } else throw new Error("Choose reset or stop.");
  } catch (error) {
    console.error(error instanceof Error ? error.message : "It failed.");
    process.exitCode = 1;
  }
}
