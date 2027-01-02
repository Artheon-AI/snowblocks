import { expect, test } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type { EditField, Field, Problem, RecordData, Requests } from "../../src/sync/records/types";
import { own } from "../own-fields";
import { jobTitle } from "./job-title";

const about = (field: string, name: string) => ({
  ...{ field, name, needed: false, made: false, operators: [] },
});
const line = { type: "text", longest: 200, lines: false } as const;
const option = (id: string, means: "won" | "lost" | null = null) => ({
  ...{ id, name: id, colour: "blue", means },
});
const choice = (field: string, options: object[]) =>
  ({ ...about(field, field), type: "choice", options }) as unknown as Field;
const all = {
  company: [{ ...about("name", "Name"), ...line }],
  contact: [
    { ...about("first_name", "First name"), ...line },
    {
      ...{ ...about("companies", "Companies"), type: "link", kind: "company", most: 20 },
      parts: [jobTitle],
    },
    { ...about("main_company", "Main company"), type: "main", of: "companies" },
    choice("status", [option("prospect"), option("customer")]),
    own("several", "Topics"),
  ],
  deal: [
    { ...about("name", "Name"), ...line },
    choice("stage", [option("new"), option("lost", "lost")]),
    { ...about("company", "Company"), type: "link", kind: "company" },
    { ...about("contacts", "Contacts"), type: "link", kind: "contact", most: 50 },
    { ...about("try_again_on", "Try again on"), type: "date" },
  ],
} as Record<string, Field[]>;

const settled = async () => {
  for (let i = 0; i < 80; i++) await Promise.resolve();
};
/** A server with these records. It notes the edits that it is sent, and saves none of them. */
async function open(...given: (Partial<RecordData> & Record<string, unknown>)[]) {
  const there = given.map((one) => ({ version: 1, name: one.id, ...one }) as RecordData);
  const sent: { id: string; edit: EditField[] }[][] = [];
  const now = { refuses: undefined as Problem | undefined, fields: all };
  const point = { revision: 1, mark: "at 1" };
  const requests = new Proxy(
    {
      trashedFields: () => Promise.resolve([]),
      countedFields: () => Promise.resolve({ records: 0, filled: {} }),
      fields: (kind) => Promise.resolve(now.fields[kind] ?? []),
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, linked: there, people: [] },
          records: there.filter(({ id }) => ids.includes(id)),
        }),
      change(_, edits) {
        sent.push(edits.map(({ id, edit }) => ({ id, edit })));
        return Promise.resolve(now.refuses ? { problem: now.refuses } : point);
      },
    } as Partial<Requests>,
    { get: (its, name) => its[name as keyof Requests] ?? (() => Promise.resolve(undefined)) },
  ) as Requests;
  const records = createRecords(kinds, requests, { restored: () => {}, unsaved: () => {} });
  await Promise.all(Object.keys(all).map(records.learn));
  const change = async (kind: string, column: string, want: string) => {
    const ids = given.filter((one) => one.kind === kind).map((one) => one.id!);
    records.editAll(ids, { kind, column }, want);
    await settled();
    const act = records.acts().at(-1)!;
    return { edits: sent.at(-1), state: act.state, left: act.left, problem: act.problem };
  };
  return { records, change, sent, now };
}
const acme = { kind: "company", id: "acme" };
const gone = { kind: "company", id: "gone", trashed_at: "2026-12-01" };
const at = (id: string, company?: string, more = {}) => ({
  ...{ kind: "contact", id, ...more },
  ...(company && { companies: [{ id: company }], main_company: company }),
});

test("a status is changed only for contacts that do not have the one of a company", async () => {
  const p = await open(acme, gone, at("ada", "acme"), at("bea"), at("cy", "gone"));
  const { edits, left } = await p.change("contact", "status", "customer");
  expect(edits?.map(({ id }) => id)).toEqual(["bea", "cy"]);
  expect(left).toEqual([{ why: "borrowed", count: 1 }]);
});

test("nothing is saved and nothing can be taken back where all of them stay as they are", async () => {
  const p = await open(acme, at("ada", "acme"), at("bea", "acme"));
  const { edits, state, left } = await p.change("contact", "status", "customer");
  expect([edits, state, left]).toEqual([undefined, "done", [{ why: "borrowed", count: 2 }]]);
  expect(p.records.undoLast()).toBe(false);
});

test("a job title goes to those who have a company", async () => {
  const p = await open(acme, at("ada", "acme"), at("bea"));
  const { edits, left } = await p.change("contact", "companies.job_title", "Buyer");
  expect(edits).toEqual([
    {
      id: "ada",
      edit: [{ field: "companies", saw: { id: "acme" }, want: { id: "acme", job_title: "Buyer" } }],
    },
  ]);
  expect(left).toEqual([{ why: "nowhere", count: 1 }]);
});

test("another company stands beside one in the trash, which keeps its link", async () => {
  const p = await open(acme, gone, at("ada", "gone"));
  const { edits } = await p.change("contact", "main_company", "acme");
  expect(edits![0]!.edit).toEqual([
    { field: "companies", saw: null, want: { id: "acme" } },
    { field: "main_company", saw: "gone", want: "acme" },
  ]);
  // Nobody sees that one, so there is nothing to empty.
  expect((await p.change("contact", "main_company", "")).state).toBe("done");
  expect(p.sent).toHaveLength(1);
});

test("several choices take the place of those that were there", async () => {
  const p = await open(at("ada", undefined, { "own.several": ["north"] }), at("bea"));
  const { edits } = await p.change("contact", "own.several", "south\nwest");
  const says = (want: string | null, saw: string | null = null) => ({
    ...{ field: "own.several", saw, want },
  });
  expect(edits).toEqual([
    { id: "ada", edit: [says(null, "north"), says("south"), says("west")] },
    { id: "bea", edit: [says("south"), says("west")] },
  ]);
  const emptied = await p.change("contact", "own.several", "");
  expect(emptied.edits).toEqual([{ id: "ada", edit: [says(null, "north")] }]);
});

test("a deal keeps what it is about, and contacts in the trash keep their link", async () => {
  const binned = { kind: "contact", id: "old", trashed_at: "2026-12-01" };
  const p = await open(...[acme, binned, { kind: "deal", id: "one", contacts: [{ id: "ada" }] }], {
    kind: "deal",
    id: "two",
    company: { id: "acme" },
    contacts: [{ id: "ada" }, { id: "old" }],
  });
  const { edits, left } = await p.change("deal", "contacts", "");
  expect(edits).toEqual([
    { id: "two", edit: [{ field: "contacts", saw: { id: "ada" }, want: null }] },
  ]);
  expect(left).toEqual([{ why: "alone", count: 1 }]);
});

test("what only a lost deal says is changed for no other one", async () => {
  const p = await open(
    { kind: "deal", id: "one", stage: "new" },
    { kind: "deal", id: "two", stage: "lost" },
    { kind: "deal", id: "three", stage: "lost", try_again_on: "2027-05-01" },
  );
  const { edits, left } = await p.change("deal", "try_again_on", "2027-05-01");
  expect(edits?.map(({ id }) => id)).toEqual(["two"]);
  expect(left).toEqual([
    { why: "barred", count: 1 },
    { why: "same", count: 1 },
  ]);
});

test("a field that somebody deleted says so, and nothing is changed", async () => {
  const p = await open(at("ada"));
  p.now.refuses = "invalid";
  p.now.fields = { ...all, contact: all["contact"]!.slice(0, -1) };
  expect(await p.change("contact", "own.several", "south")).toMatchObject({
    ...{ state: "refused", problem: "field_gone" },
  });
  // By now the page knows it, and asks nobody.
  const { length } = p.sent;
  expect((await p.change("contact", "own.several", "south")).problem).toBe("field_gone");
  expect(p.sent).toHaveLength(length);
});
