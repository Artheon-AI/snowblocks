// The server without its database: one that comes later, one that goes away while people work, and
// one that no waiting makes usable.
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

import { launch } from "./support.mts";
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
