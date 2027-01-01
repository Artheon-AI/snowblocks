import { Database } from "bun:sqlite";
import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

export const logs = path.resolve("target/test-all");

/** Checks share programs and logs, and must not read the query cache while it is replaced. */
export function lockCheckout() {
  return lock(path.join(logs, "lock"), "another check or query preparation in this checkout");
}

/** Full runs and the long sync journey can starve each other's browsers on Linux. */
export function lockFullRun() {
  const cache = process.env.XDG_CACHE_HOME || path.join(homedir(), ".cache");
  return lock(
    path.join(cache, "snowblocks", "test-all.lock"),
    "the full run or long sync journey in another checkout",
  );
}

/** SQLite gives the lock back even when the process is killed. */
async function lock(file: string, waitingFor: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  const held = new Database(file);
  // Keep the handle alive until exit, or Bun can collect it and release the lock early.
  process.on("exit", () => held.close());
  for (let told = false; ; told = true)
    try {
      held.run("BEGIN EXCLUSIVE");
      return;
    } catch (error) {
      if ((error as { code?: string }).code !== "SQLITE_BUSY") throw error;
      if (!told) console.log(`Waiting for ${waitingFor}.`);
      await delay(500);
    }
}
