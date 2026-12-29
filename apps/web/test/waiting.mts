// The server starts before its database.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { binary, freePort, launch, servers, stop } from "./support.mts";
import { seedTeam, signIn } from "./team.mts";
import type { Postgres } from "../../../scripts/postgres.ts";

/** What the server says about itself, or nothing while nobody answers there. */
async function state(url: string) {
  const answer = await fetch(url + "/api/readiness").catch(() => undefined);
  return answer && ((await answer.json()) as { status: string }).status;
}

/** As after a restart of the machine, when PostgreSQL takes longer than Snowblocks. */
export async function checkLateDatabase(database: Postgres) {
  const { running, instance_id } = await seedTeam(database, "late-code");
  await running.stop();
  database.stop();
  const late = await launch(database, running.port, async (url) => {
    while (!(await state(url))) await delay(50);
    // Longer than any single try, so it has to go on trying.
    for (let i = 0; i < 30; i++) {
      assert.equal(await state(url), "starting");
      await delay(100);
    }
    database.start();
  });
  assert.equal(await state(late.url), "claimed");
  const alex = await signIn(late.url, instance_id, "alex");
  assert.equal((await alex.enter("North")).context.actor.instance_id, instance_id);
  // It says once why it waits, and not at every try.
  assert.equal(late.logs().match(/Could not connect/g)?.length, 1, late.logs());
  await late.stop();
}

/** The database that is frozen right now. An interrupt has to wake it, or it cannot be stopped. */
export let frozen: number | undefined;

/** A server that is still waiting for its database stops when it is told to. */
export async function stopsWhileStarting(database: Postgres) {
  const [pid] = readFileSync(path.join(database.socket, "data/postmaster.pid"), "utf8").split("\n");
  const port = await freePort();
  // It lets everyone connect and answers nobody.
  frozen = Number(pid);
  process.kill(frozen, "SIGSTOP");
  const child = spawn(binary, [], {
    env: {
      ...{ PATH: process.env.PATH, SNOWBLOCKS_DATABASE_SOCKET: database.socket },
      ...{ SNOWBLOCKS_HOST: "127.0.0.1", SNOWBLOCKS_PORT: String(port) },
    },
    stdio: "ignore",
  });
  servers.add(child);
  try {
    let status = "";
    for (let i = 0; status !== "starting" && i < 100; i++) {
      await delay(50);
      const answer = await fetch(`http://127.0.0.1:${port}/api/readiness`).catch(() => undefined);
      status = answer ? ((await answer.json()) as { status: string }).status : "";
    }
    assert.equal(status, "starting");
    const started = performance.now();
    await stop(child);
    assert(performance.now() - started < 3000, "It waited for the database before it stopped");
  } finally {
    process.kill(Number(pid), "SIGCONT");
    frozen = undefined;
  }
}
