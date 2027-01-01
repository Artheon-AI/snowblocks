import { randomUUID } from "node:crypto";

import { ask, measure, pick, save, type Context } from "./asking.ts";
import { type Request } from "./deals.ts";

type Row = { id: string };
type Page = { records: Row[]; count: number; next?: string };
type Query = Record<string, unknown>;
const sort = (field: string, descending = false) => ({ field, descending });
const open = { field: "finished_at", is: "empty" };
const due = [sort("due"), sort("created_at")];
const notes = { kind: "note", sort: [sort("created_at", true)], overall: true, lines: true };
const list = (who: Context, query: Query) =>
  ask<Page>(who, "records/list", { ...query, worth: true, runs: true });
const account = (who: Context) => (who.workspace["actor"] as { account_id: string }).account_id;
const tasks = (who?: Context) => ({
  kind: "task",
  sort: due,
  by_day: true,
  where: who ? [open, { field: "owner", is: "is", value: account(who) }] : [open],
});

/** The same requests alone and in the mix. Give every writer their own next edit,
 * also if the previous person has not heard back from the server yet. */
export async function entryRequests(
  people: Context[],
  company: string,
  sql: (text: string) => string,
) {
  const who = people[0]!;
  const workspace = String(who.workspace["workspace_id"]);
  const stages = sql(
    `SELECT id FROM record_options WHERE workspace_id='${workspace}' AND list='stage' AND means IN ('won','lost')`,
  ).split("\n");
  const inPlay = { field: "stage", is: "is_not", value: stages };
  const steps = { kind: "deal", sort: [sort("next_step")], where: [inPlay] };
  const without = {
    kind: "deal",
    sort: [sort("expected_close")],
    where: [inPlay, { field: "next_step", is: "empty" }],
  };
  const available = sql(
    `SELECT a.task_id FROM entry_about a WHERE a.workspace_id='${workspace}' AND a.open
        AND a.deal_id IS NOT NULL AND NOT EXISTS (SELECT FROM entry_about b
          WHERE b.workspace_id=a.workspace_id AND b.entry_id=a.task_id AND b.company_id IS NOT NULL)
        ORDER BY a.task_id LIMIT 10000`,
  ).split("\n");
  const text = "Visit on Friday\nConfirm the time";
  // Start with drafts in case the first two people write before anyone adds a note.
  const writing = Array.from({ length: 20 }, () => randomUUID());
  await save(
    who,
    writing.map((id) => ({ kind: "note", id, add: { text } })),
  );
  const add = (): Request => {
    const id = randomUUID();
    return {
      called: "new",
      work: async () => {
        await save(pick(people), [{ kind: "note", id, add: { text } }]);
        writing.push(id);
      },
    };
  };
  const again = (): Request => {
    const id = writing.shift();
    if (!id) throw new Error("No saved draft for the two writers.");
    const edit = (who: Context, want: string) =>
      save(who, [{ kind: "note", id, version: 1, edit: [{ field: "text", saw: text, want }] }]);
    return {
      called: "two people on different lines",
      work: () =>
        Promise.all([
          edit(people[0]!, "Visit on Monday\nConfirm the time"),
          edit(people[1]!, "Visit on Friday\nAsk about the contract"),
        ]),
    };
  };
  const read = (query: Query): Request => ({ called: "", work: () => list(pick(people), query) });
  const requests = {
    mine: (): Request => {
      const reader = pick(people);
      return { called: "", work: () => list(reader, tasks(reader)) };
    },
    everyone: () => read(tasks()),
    steps: () => read(steps),
    without: () => read(without),
    finish: (): Request => ({
      called: "",
      work: () => {
        const id = available.pop();
        if (!id) throw new Error("No more open tasks.");
        return save(pick(people), [{ kind: "task", id, finish: true }]);
      },
    }),
    write: add,
    again,
    notes: () => read(notes),
    searchNotes: () => read({ ...notes, search: "contract" }),
    activity: (): Request => ({
      called: "",
      work: () => ask(pick(people), "records/history", { id: company }),
    }),
  };
  return { requests, steps };
}

/** The page asks for IDs behind the first rows. A cursor can also continue with whole rows. */
export async function following(
  who: Context,
  steps: Query,
  {
    busy,
    company,
    contact,
    deal,
  }: { busy: string; company: string; contact: string; deal: string },
) {
  let met = true;
  const on = { kind: "task", sort: due, where: [open, { field: "around", is: "is", value: busy }] };
  for (const [what, query] of [
    ["Tasks for one person", tasks(who)],
    ["Tasks for everyone", tasks()],
    ["Open deals by next step", steps],
    ["Notes", notes],
    ["Tasks of a company", on],
  ] as const) {
    const first = await list(who, query);
    if (!first.next || (query === on && first.count !== 12000))
      throw new Error(`Incomplete list: ${what}`);
    const asked = { ...query, cursor: first.next };
    if (!(await measure(`${what}, IDs`, 250, () => ask(who, "records/ids", asked)))) met = false;
    if (query === steps && !(await measure("Next page by next step", 100, () => list(who, asked))))
      met = false;
  }
  if (!(await measure("Company with 12,000 tasks", 100, () => list(who, on)))) met = false;
  if (!(await measure("First tasks on the company", 100, () => list(who, { ...on, limit: 8 }))))
    met = false;
  for (const [what, kind, value] of [
    ["Files of the company with 12,000 tasks", "file", busy],
    ["Files of the company with 600 linked records", "file", company],
    ["Files of a contact", "file", contact],
    ["Files of a deal", "file", deal],
    ["Notes of the company with 600 linked records", "note", company],
  ] as const) {
    const query = {
      kind,
      sort: [sort("created_at", true)],
      where: [{ field: "around", is: "is", value }],
    };
    const read = async () => {
      const page = await list(who, query);
      if (value === company ? page.count !== 4000 : value !== busy && !page.count)
        throw new Error(`${what} returned ${String(page.count)}`);
      return page;
    };
    if (!(await measure(what, 100, read))) met = false;
  }
  if (
    !(await measure("Contact name after @", 150, () =>
      list(who, { kind: "contact", named: "nor", limit: 30 }),
    ))
  )
    met = false;
  return met;
}
