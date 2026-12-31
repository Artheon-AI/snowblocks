import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { loadavg } from "node:os";

import { ask, save, type Context } from "./asking.ts";

type Page = {
  entries: { entry: string; id: string }[];
  next: string;
  older: number;
  available: string[];
};
const host = () => loadavg()[0]!.toFixed(2);

/** Nearest rank. In a group of twenty the nineteenth counts, even when the last one is slow. */
function report(what: string, ms: number[], limit: number, before: string, every = false) {
  const values = ms.toSorted((a, b) => a - b);
  const p95 = values[Math.ceil(values.length * 0.95) - 1]!;
  const median = (values[9]! + values[10]!) / 2;
  const worst = values.at(-1)!;
  const met = (every ? worst : p95) <= limit;
  console.log(
    `  ${what} (${String(values.length)}): median ${median.toFixed(1)} ms, p95 ${p95.toFixed(1)} ms, max ${worst.toFixed(1)} ms, limit ${String(limit)} ms. Load ${before} to ${host()}.${met ? "" : " OVER"}`,
  );
  return met;
}

/** Measure on its own, in the same large workspace as the lists, after they are done. */
export async function activity(
  owner: Context,
  sql: (text: string) => string,
  restart: () => Promise<void>,
) {
  const company = randomUUID();
  await save(owner, [{ id: company, kind: "company", add: { name: "Quay Works" } }]);
  const workspace = String(owner.workspace["workspace_id"]);
  const person = (owner.workspace["actor"] as { account_id: string }).account_id;
  console.log(
    "\nActivity of a company with 600 linked records, 35,000 changes and 12,000 entries.",
  );
  const fixture = readFileSync(new URL("./activity.sql", import.meta.url), "utf8");
  sql(`\\set workspace ${workspace}
\\set company ${company}
\\set person ${person}
${fixture}`);
  sql("VACUUM ANALYZE");

  const read = async (ms: number[], remaining: number, cursor?: string) => {
    const start = performance.now();
    const page = await ask<Page>(owner, "records/history", { id: company, cursor });
    ms.push(performance.now() - start);
    if (
      page.entries.length !== 25 ||
      page.older !== remaining - 25 ||
      !page.next ||
      page.available.join(",") !== "change,file,note,task"
    )
      throw new Error(
        `Incomplete activity page, ${String(page.older)} older, ${page.available.join(",")}.`,
      );
    return page.next;
  };
  const cold: number[] = [];
  let before = host();
  let next = "";
  for (let i = 0; i < 20; i++) {
    await restart();
    next = await read(cold, 47000);
  }
  let met = report("First after restarting the server", cold, 300, before, true);
  // Measure both orders and then alternate. Check each group of twenty on its own.
  for (const [round, order] of [
    [undefined, next],
    [next, undefined],
  ].entries()) {
    for (const cursor of order) {
      const times: number[] = [];
      before = host();
      for (let i = 0; i < 20; i++) await read(times, cursor ? 46975 : 47000, cursor);
      const page = cursor ? "Second page" : "First page";
      if (!report(`${page}, round ${String(round + 1)}`, times, 100, before)) met = false;
    }
  }
  const first: number[] = [];
  const second: number[] = [];
  before = host();
  for (let i = 0; i < 20; i++) {
    next = await read(first, 47000);
    await read(second, 46975, next);
  }
  if (!report("First page, alternating", first, 100, before)) met = false;
  if (!report("Second page, alternating", second, 100, before)) met = false;

  // Move 500 finished tasks back and forth. This replaces 500 pointers on every save.
  const rows = sql(`SELECT t.entry_id, t.contact_id FROM timeline t
    WHERE t.workspace_id = '${workspace}' AND t.kind='task' AND t.contact_id IS NOT NULL
      AND NOT EXISTS (SELECT FROM contact_companies c WHERE c.workspace_id=t.workspace_id
        AND c.contact_id=t.contact_id AND c.company_id='${company}') LIMIT 500`);
  const tasks = rows.split("\n").map((row) => row.split("|"));
  if (tasks.length !== 500) throw new Error("Too few finished tasks.");
  const moves: number[] = [];
  before = host();
  for (let i = 0; i < 20; i++) {
    const batch = tasks.map(([id, contact]) => {
      const was = { kind: "contact", id: contact };
      const to = { kind: "company", id: company };
      return {
        kind: "task",
        id,
        edit: [
          { field: "about", saw: i % 2 ? to : was },
          { field: "about", want: i % 2 ? was : to },
        ],
      };
    });
    const start = performance.now();
    const saved = await save<{ records: unknown[] }>(owner, batch);
    moves.push(performance.now() - start);
    if (saved.records.length !== 500) throw new Error("Incomplete move.");
  }
  return report("Move 500 tasks", moves, 2000, before, true) && met;
}
