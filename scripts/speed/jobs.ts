import { randomUUID } from "node:crypto";
import { setTimeout as pause } from "node:timers/promises";

import { ask, type Context, host, report, save } from "./asking.ts";
import type { Sql } from "./own-data.ts";

type Job = { id: string; run: string; state: string; total: number; done: number; changed: number };
const show = (who: Context, id: string) => ask<Job>(who, "jobs/show", { id });
const start = (who: Context, selection: object, location: string) =>
  ask<Job>(who, "records/change", {
    operation_id: randomUUID(),
    kind: "contact",
    set: { location },
    ...selection,
  });

async function beside(job: Job, people: Context[], undo: boolean, other: string, place: string) {
  const who = people[0]!;
  const read = () =>
    ask<{ records: { location?: string }[] }>(who, "records/read", { ids: [other] });
  let saw = (await read()).records[0]!.location ?? null;
  const before = host();

  const started = performance.now();
  // Only edits made while the worker is saving parts count.
  while (job.done === 0 && job.state === "running" && performance.now() - started < 30000) {
    await pause(50);
    job = await show(who, job.id);
  }
  if (!job.done) throw new Error("The job did not start.");
  const times: number[] = [];
  let progress = 0;
  let refresh = 0;
  const pages = Array.from({ length: 20 }, (_, i) => people[i % people.length]!);
  const watching = [];
  for (let i = 0; i < 200; i++) {
    const now = performance.now();
    if (now >= progress) {
      progress = now + 2000;
      watching.push(Promise.all(pages.map((person) => show(person, job.id))));
    }
    if (now >= refresh) {
      refresh = now + 5000;
      watching.push(
        Promise.all(
          pages.flatMap((person) => [
            ask(person, "records/list", { kind: "contact" }),
            ask(person, "records/read", { ids: [other] }),
          ]),
        ),
      );
    }
    const want = `${place} ${String(i)}`;
    const tick = performance.now();
    await save(who, [{ kind: "contact", id: other, edit: [{ field: "location", saw, want }] }]);
    times.push(performance.now() - tick);
    saw = want;
    await pause(10);
  }
  await Promise.all(watching);
  job = await show(who, job.id);
  if (job.state !== "running") throw new Error("The job ended before the last edit.");
  while (job.state === "running" && performance.now() - started < 180000) {
    await pause(250);
    job = await show(who, job.id);
  }
  if (job.changed !== 25000) throw new Error(`Only ${String(job.changed)} contacts changed.`);
  return report(
    undo
      ? "An edit beside the undo of 25,000 contacts"
      : "An edit beside a change of 25,000 contacts",
    times,
    50,
    before,
  );
}

async function first(owner: Context, sql: Sql, place: string) {
  const times: number[] = [];
  const before = host();
  for (let i = 0; i < 200; i++) {
    const tick = performance.now();
    const job = await start(owner, { where: [], count: 100000 }, place);
    times.push(performance.now() - tick);
    if (job.state !== "running" || job.total !== 100000)
      throw new Error("Expected 100,000 contacts.");
    // This measures acceptance alone. Clear this job from the disposable
    // database before taking the next sample, outside the timed request.
    sql(
      `DELETE FROM jobs WHERE workspace_id='${String(owner.workspace["workspace_id"])}' AND id='${job.id}'`,
    );
  }
  return report("First answer for 100,000 contacts", times, 1000, before);
}

export async function jobs(owner: Context, people: Context[], sql: Sql) {
  const ids =
    sql(`SELECT id FROM contacts WHERE workspace_id='${String(owner.workspace["workspace_id"])}'
    AND trashed_at IS NULL ORDER BY id LIMIT 25001`).split("\n");
  const other = ids.pop()!;
  let met = true;
  for (const place of ["Oslo East", "Oslo West"]) {
    sql("ANALYZE");
    const change = await start(owner, { ids, count: 25000 }, place);
    if (!(await beside(change, people, false, other, place))) met = false;
    sql("ANALYZE");
    const { job } = await ask<{ job: Job }>(owner, "records/undo", {
      operation_id: randomUUID(),
      id: change.run,
    });
    if (!(await beside(job, people, true, other, place))) met = false;
    ids.reverse();
  }
  for (const place of ["North", "South"]) {
    sql("ANALYZE");
    if (!(await first(owner, sql, place))) met = false;
  }
  return met;
}
