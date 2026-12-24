import { Database } from "bun:sqlite";
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseEnv } from "node:util";

import { portProblem } from "./ports";

// Writes .env for this checkout. The main checkout gets the usual ports, and every Git worktree
// gets two of its own, so that all of them run side by side.

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" });
const keys = ["SNOWBLOCKS_PORT", "SNOWBLOCKS_WEB_PORT"] as const;

/** The ports in the settings of all checkouts of this repository, running or not. */
function promised() {
  const ports = new Set<number>();
  for (const field of git("worktree", "list", "--porcelain", "-z").split("\0")) {
    if (!field.startsWith("worktree ")) continue;
    const file = path.join(field.slice("worktree ".length), ".env");
    if (!existsSync(file)) continue;
    const settings = parseEnv(readFileSync(file, "utf8"));
    for (const key of keys) ports.add(Number(settings[key]));
  }
  return ports;
}

async function freePorts() {
  const taken = promised();
  // Below the ports that systems hand out by themselves, and away from the usual ones.
  for (let n = 1; n < 100; n++) {
    const pair = [3100 + n, 5200 + n] as const;
    if (pair.some((port) => taken.has(port))) continue;
    const problems = await Promise.all(pair.map((port) => portProblem("127.0.0.1", port)));
    if (problems.every((problem) => !problem)) return pair;
  }
  throw new Error(
    `No free ports are left for this worktree. Remove worktrees you no longer need, or copy .env.example to .env and set ${keys.join(" and ")}.`,
  );
}

async function write() {
  if (existsSync(".env")) return "Kept existing .env (local changes preserved).";
  const example = readFileSync(".env.example", "utf8");
  // Only a worktree has a Git directory apart from the one that all checkouts share.
  const [own, shared] = existsSync(".git")
    ? git("rev-parse", "--path-format=absolute", "--git-dir", "--git-common-dir").split("\n")
    : [];
  if (!shared || own === shared) {
    writeFileSync(".env", example, { flag: "wx" });
    return "Created .env from .env.example.";
  }
  // One worktree at a time. SQLite gives the lock back when this process ends for any reason.
  using lock = new Database(path.join(shared, "snowblocks-ports.lock"));
  lock.run("PRAGMA busy_timeout = 30000");
  lock.run("BEGIN EXCLUSIVE");
  const ports = await freePorts();
  let settings = example;
  for (const [index, key] of keys.entries())
    settings = settings.replace(new RegExp(`^${key}=.*$`, "m"), `${key}=${String(ports[index])}`);
  writeFileSync(".env", settings, { flag: "wx" });
  return `Created .env with ports of its own for this worktree: ${ports.join(" for the server and ")} for the web client.`;
}

try {
  console.log(await write());
} catch (error) {
  console.error(error instanceof Error ? error.message : "Could not write .env.");
  process.exitCode = 1;
}
