import { randomUUID } from "node:crypto";

import { ask, at, host, round, save, type Context } from "./asking.ts";

// What takes longer the more happened before: the recent changes, an undo, what an agent did, and
// erasing somebody. Each by itself, one after the other, while nothing else happens. It changes and
// erases contacts, so it comes last.

/** So many contacts are erased, and so many does an agent change. */
const ERASED = 5_000;
const CHANGED = 10_000;
/** Who is erased last is in so many deals, each with a note that is as long as one can be. */
const DEALS = 500;
const NOTE = 5_000;
/** So many records go into one request. */
const TOGETHER = 500;
/** For so long erasing somebody may hold the workspace. */
const HOLDS = 2_000;

type Id = { id: string };
/** What a deal says that is lost: its stage, and why. */
export type Lost = { stage: string; lost_because: string };
type Row = { what: string; ms: number[]; limit?: number };

const parts = <T>(all: T[], size = TOGETHER) =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, part) =>
    all.slice(part * size, (part + 1) * size),
  );

function isSo(so: boolean, what: string): asserts so {
  if (!so) throw new Error(`The long history: ${what}`);
}

async function timed<Answer>(took: number[], work: () => Promise<Answer>) {
  const from = performance.now();
  const answer = await work();
  took.push(performance.now() - from);
  return answer;
}

async function erase(owner: Context, ids: string[], took: number[]) {
  await save(
    owner,
    ids.map((id) => ({ kind: "contact", id, trash: true })),
  );
  const erased = await timed(took, () =>
    ask<{ ids: string[] }>(owner, "records/erase", { operation_id: randomUUID(), ids }),
  );
  isSo(erased.ids.length === ids.length, "not everybody was erased.");
}

/** The recent changes, and an undo of one edit. */
async function read(owner: Context, contact: string, times: number, when: string) {
  const [recent, before, undo]: [number[], number[], number[]] = [[], [], []];
  const location = async () => {
    const asked = { ids: [contact] };
    const { records } = await ask<{ records: { location?: string }[] }>(
      owner,
      "records/read",
      asked,
    );
    return records[0]!.location ?? null;
  };
  type History = { entries: Id[]; next: string };
  for (let left = times; left; left--) {
    const first = await timed(recent, () => ask<History>(owner, "records/history", {}));
    const second = await timed(before, () =>
      ask<History>(owner, "records/history", { cursor: first.next }),
    );
    isSo(first.entries.length === 25 && second.entries.length === 25, "a page is not full.");
    const saw = await location();
    const edit = [{ field: "location", saw, want: `Quay ${String(left)}` }];
    await save(owner, [{ kind: "contact", id: contact, edit }]);
    const { entries } = await ask<History>(owner, "records/history", { id: contact });
    const undone = await timed(undo, () =>
      ask<{ records: number }>(owner, "records/undo", {
        operation_id: randomUUID(),
        id: entries[0]!.id,
      }),
    );
    isSo(undone.records === 1 && (await location()) === saw, "an undo did nothing.");
  }
  return [
    { what: `Recent changes ${when}`, ms: recent },
    { what: `Those before them ${when}`, ms: before },
    { what: `Undo an edit ${when}`, ms: undo },
  ];
}

/** The first contacts by their name, more than one answer has. */
async function first(owner: Context, most: number) {
  const all: string[] = [];
  for (let cursor: string | null | undefined; all.length < most && cursor !== null;) {
    type Ids = { ids: string[]; next: string | null };
    const asked = { kind: "contact", ...(cursor && { cursor }) };
    const page: Ids = await ask(owner, "records/ids", asked);
    all.push(...page.ids);
    cursor = page.next;
  }
  isSo(all.length >= most, "there are too few contacts.");
  return all.slice(0, most);
}

/** An agent changes many contacts, and its person looks at what is left of it. */
async function ofAnAgent(owner: Context, contacts: string[], times: number): Promise<Row[]> {
  let mark = "";
  let revision = 0;
  for (const ids of parts(contacts)) {
    type Contacts = { records: (Id & { location?: string })[] };
    const some = await Promise.all(
      parts(ids, 100).map((ids) => ask<Contacts>(owner, "records/read", { ids })),
    );
    const records = some.flatMap(({ records }) => records);
    const edits = records.map(({ id, location = null }) => ({
      ...{ kind: "contact", id },
      edit: [{ field: "location", saw: location, want: "Quay of the agent" }],
    }));
    ({ mark, revision } = await save<{ mark: string; revision: number }>(owner, edits, {
      agent: "Speed",
    }));
  }
  // What each page of its person hears after the agent changed something.
  type Did = { kind: string; values: number; records: number }[];
  type News = { records: { runs: { own: { run: string; did: Did } } } };
  const [counted, first, next]: [number[], number[], number[]] = [[], [], []];
  for (let left = times; left; left--) {
    const { own } = (
      await timed(counted, () =>
        ask<News>(owner, "blocks/changes", {
          ...{ after: 0, seen: [], wait: false, role: null, people: null },
          records: { revision, mark, runs: "" },
        }),
      )
    ).records.runs;
    isSo(own.did[0]!.records === contacts.length, "the run is not as large as it should be.");
    type Page = { records: Id[]; did: Did; next: string };
    const page = await timed(first, () => ask<Page>(owner, "records/run", { run: own.run }));
    isSo(page.did[0]!.values === contacts.length, "the window counts something else.");
    await timed(next, () => ask(owner, "records/run", { run: own.run, cursor: page.next }));
  }
  const many = `${contacts.length.toLocaleString("en")} records`;
  return [
    { what: `Count a run of ${many}`, ms: counted },
    { what: "The first page of its window", ms: first },
    { what: "The next page of it", ms: next },
  ];
}

/** Somebody who is in many deals with long notes, in which they are named. */
async function inManyDeals(owner: Context, lost: Lost, times: number): Promise<Row> {
  const took: number[] = [];
  for (let left = times; left; left--) {
    const person = randomUUID();
    await save(owner, [
      { kind: "contact", id: person, add: { first_name: "Ylva", last_name: "Sund" } },
    ]);
    const note = `Ylva Sund said that it is too early. ${"They want to see the next one. ".repeat(NOTE)}`;
    const deals = Array.from({ length: DEALS }, (_, at) => ({
      kind: "deal",
      id: randomUUID(),
      add: {
        ...{ name: `Quay ${String(at)}`, contacts: [{ id: person }], ...lost },
        lost_note: note.slice(0, NOTE).trim(),
      },
    }));
    // The notes of all of them are too much for one request.
    for (const some of parts(deals, 100)) await save(owner, some);
    await erase(owner, [person], took);
    const asked = { ids: deals.slice(0, 1).map(({ id }) => id) };
    const { records } = await ask<{ records: { lost_note: string; contacts?: object[] }[] }>(
      owner,
      "records/read",
      asked,
    );
    isSo(
      !records[0]!.lost_note.includes("Ylva") && !records[0]!.contacts,
      "a deal still names them.",
    );
  }
  return { what: `Erase whoever is in ${String(DEALS)} deals`, ms: took, limit: HOLDS };
}

/** Measure all of it and say it. Gives whether each limit is met. */
export async function longHistory(owner: Context, lost: Lost, times: number) {
  const [one, ...others] = await first(owner, 1 + ERASED + CHANGED);
  const rows: Row[] = await read(owner, one!, times, "before");
  const erased: number[] = [];
  for (const ids of parts(others.slice(0, ERASED))) {
    const before = host();
    await erase(owner, ids, erased);
    console.log(
      `  Erase ${String(ids.length)} contacts, batch ${String(erased.length)}: ${erased.at(-1)!.toFixed(1)} ms. Load ${before} to ${host()}.`,
    );
  }
  rows.push(
    { what: `Erase ${String(TOGETHER)} contacts`, ms: erased, limit: HOLDS },
    ...(await read(owner, one!, times, "after")),
    ...(await ofAnAgent(owner, others.slice(ERASED), times)),
    await inManyDeals(owner, lost, 3),
  );
  console.log(`\nWith a long history, by itself: before and after ${ERASED.toLocaleString("en")} contacts were erased.
  ${"".padEnd(34)}   95th middle  limit  requests`);
  let met = true;
  for (const { what, ms, limit } of rows) {
    // Of those with a limit each one counts, because everybody waits meanwhile.
    const over = limit !== undefined && Math.max(...ms) > limit;
    if (over) met = false;
    console.log(
      `  ${what.padEnd(34)} ${round(at(ms, 0.95))} ${round(at(ms, 0.5))} ${String(limit ?? "").padStart(6)} ${String(ms.length).padStart(9)}${over ? "  OVER" : ""}`,
    );
  }
  return met;
}
