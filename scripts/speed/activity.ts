import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import { ask, save, report, host, type Context } from "./asking.ts";

type Page = {
  entries: { entry: string; id: string }[];
  next: string;
  older: number;
  available: string[];
};
/** Both companies are new so nothing that was linked before can change the counts. */
export async function fillEntries(owner: Context, sql: (text: string) => string) {
  const company = randomUUID();
  const busy = randomUUID();
  await save(owner, [
    { id: company, kind: "company", add: { name: "Quay Works" } },
    { id: busy, kind: "company", add: { name: "Long List" } },
  ]);
  const workspace = String(owner.workspace["workspace_id"]);
  const person = (owner.workspace["actor"] as { account_id: string }).account_id;
  console.log(
    "\nActivity of a company with 600 linked records, 35,000 changes and 12,000 entries.",
  );
  const fixture = readFileSync(new URL("./activity.sql", import.meta.url), "utf8");
  sql(`\\set workspace ${workspace}
\\set busy ${busy}
\\set company ${company}
\\set person ${person}
${fixture}`);
  sql("VACUUM ANALYZE");

  const counts =
    sql(`SELECT count(*), count(*) FILTER (WHERE finished_at IS NULL AND trashed_at IS NULL),
    (SELECT count(*) FROM notes WHERE workspace_id='${workspace}'),
    (SELECT count(*) FROM files WHERE workspace_id='${workspace}')
    FROM tasks WHERE workspace_id='${workspace}'`);
  if (counts !== "400000|100000|50000|20000") throw new Error(`Incomplete fill: ${counts}`);
  console.log("400,000 tasks (100,000 open), 50,000 notes and 20,000 files.");
  // Choose records with files from the same company, also when the IDs change.
  const [contact, deal] = sql(`SELECT
    (SELECT a.contact_id FROM entry_about a JOIN contact_companies c
        ON c.workspace_id=a.workspace_id AND c.contact_id=a.contact_id
        WHERE a.workspace_id='${workspace}' AND c.company_id='${company}' AND a.file_id IS NOT NULL
        GROUP BY a.contact_id ORDER BY count(*) DESC, a.contact_id LIMIT 1),
    (SELECT a.deal_id FROM entry_about a JOIN deals d
        ON d.workspace_id=a.workspace_id AND d.id=a.deal_id
        WHERE a.workspace_id='${workspace}' AND d.company='${company}' AND a.file_id IS NOT NULL
        GROUP BY a.deal_id ORDER BY count(*) DESC, a.deal_id LIMIT 1)`).split("|");
  if (!contact || !deal) throw new Error("Missing contact or deal with files");
  return { company, busy, contact, deal };
}

/** What the page asks for: each choice of "What shows", what is older there, and the six of the overview. */
async function choices(owner: Context, company: string) {
  let met = true;
  const read = async (ms: number[], asks: object) => {
    const start = performance.now();
    const page = await ask<Page>(owner, "records/history", { id: company, ...asks });
    ms.push(performance.now() - start);
    return page;
  };
  /** How many there are of each kind. Together they are all. */
  const counts: number[] = [];
  for (const show of ["change", "note", "task", "file"]) {
    const { entries, next, older } = await read([], { show });
    if (entries.length !== 25 || !next) throw new Error(`Too few of ${show}.`);
    counts.push(older + 25);
    for (const cursor of [undefined, next]) {
      const times: number[] = [];
      const before = host();
      for (let i = 0; i < 20; i++) {
        const page = await read(times, { show, cursor });
        if (page.entries.length !== 25 || page.older !== older - (cursor ? 25 : 0))
          throw new Error(`Incomplete page of ${show}, ${String(page.older)} older.`);
      }
      if (!report(`Only ${show}, ${cursor ? "second" : "first"} page`, times, 100, before))
        met = false;
    }
  }
  if (counts.reduce((sum, one) => sum + one) !== 47000)
    throw new Error(`The kinds are not all of it: ${counts.join(", ")}.`);
  const times: number[] = [];
  const before = host();
  for (let i = 0; i < 20; i++) {
    const page = await read(times, { limit: 6 });
    if (page.entries.length !== 6 || page.older !== 46994) throw new Error("Not the newest six.");
  }
  return report("The newest six", times, 100, before) && met;
}

export async function activity(
  owner: Context,
  sql: (text: string) => string,
  restart: () => Promise<void>,
  company: string,
) {
  const workspace = String(owner.workspace["workspace_id"]);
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

  if (!(await choices(owner, company))) met = false;

  // Move 500 finished tasks back and forth. This replaces 500 pointers on every save.
  const rows = sql(`SELECT t.entry_id, t.contact_id FROM timeline t
    WHERE t.workspace_id = '${workspace}' AND t.kind='task' AND t.contact_id IS NOT NULL
      AND (SELECT count(*) FROM entry_about a WHERE a.workspace_id=t.workspace_id AND a.entry_id=t.entry_id)=1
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
