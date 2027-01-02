import { expect, test } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type {
  Entry,
  Field,
  FieldChange,
  News,
  RecordData,
  Requests,
} from "../../src/sync/records/types";
import { own } from "../own-fields";

const settled = () => new Promise((done) => setTimeout(done, 5));
const tier = { ...own("text", "Tier"), field: "own.tier", id: "tier" } as Field;
const size = { ...own("text", "Size"), field: "own.size", id: "size" } as Field;
const jonas = { name: "Jonas Weber", username: "jonas" };

/** A page over a server with one company and two fields of the team, one of which comes and goes. */
async function page() {
  let revision = 1;
  const values: Record<string, unknown> = { "own.tier": "Gold", "own.size": "Small" };
  const point = () => ({ revision, mark: `mark-${String(revision)}` });
  let where: "there" | "trash" | "gone" = "there";
  const entries: Entry[] = [];
  const sent: string[] = [];
  const read: string[][] = [];
  const done = new Map<string, object>();
  const fields = () => (where === "there" ? [tier, size] : [size]);
  function put(to: typeof where, by = jonas) {
    revision++;
    const what = to === "there" ? "restored" : to === "gone" ? "erased" : "removed";
    where = to;
    entries.unshift({
      ...{ entry: "save", id: `change-${String(revision)}`, revision, at: "", source: "browser" },
      ...{ person: by, agent: null, count: 0, records: [] },
      shape: { fields: [{ id: "tier", key: "own.tier", kind: "company", name: "Tier", what }] },
    } as unknown as Entry);
    return point();
  }
  const acme = () => {
    const its = fields().map(({ field }) => [field, values[field]]);
    return {
      ...{ kind: "company", id: "acme", name: "Acme", version: 1 },
      ...Object.fromEntries(its),
    } as RecordData;
  };
  const around = () => ({ ...point(), linked: [], people: [] });
  const requests = {
    fields: () => Promise.resolve(fields()),
    trashedFields: () =>
      Promise.resolve(where === "trash" ? [{ ...tier, trashed_at: "2026-12-16" }] : []),
    countedFields: () => Promise.resolve({ records: 3, filled: { "own.tier": 1, "own.size": 1 } }),
    read(ids: string[]) {
      read.push(ids);
      return Promise.resolve({ ...around(), records: [acme()] });
    },
    history: () => Promise.resolve({ ...around(), entries, next: null }),
    save(_: string, __: string, ___: string, [edit]: { field: string; want?: unknown }[]) {
      sent.push(`${edit!.field} ${String(edit!.want)}`);
      const isThere = fields().some(({ field }) => field === edit!.field);
      if (!isThere || edit!.want === "Not this") return Promise.resolve({ problem: "invalid" });
      values[edit!.field] = edit!.want;
      revision++;
      return Promise.resolve({ version: 1, ...point() });
    },
    field(operation: string, change: FieldChange) {
      if (done.has(operation)) return Promise.resolve(done.get(operation));
      const is = { field: "own.tier", name: "Tier" };
      const answer =
        "remove" in change
          ? where !== "there"
            ? { problem: "field_unknown" }
            : change.remove.count === 1
              ? { ...is, ...put("trash") }
              : { problem: "field_used", records: 1 }
          : where !== "trash"
            ? { problem: "field_unknown" }
            : { ...is, ...put("restore" in change ? "there" : "gone") };
      done.set(operation, answer);
      return Promise.resolve(answer);
    },
    undo(operation: string) {
      const isGone = where === "gone";
      const stayed = { kind: "field", id: "tier", field: "removed", because: "erased" };
      return Promise.resolve({
        ...{ undo: operation, changes: 1, records: 0, left: 0, ...around() },
        ...(isGone
          ? { stayed: [stayed], stayed_count: 1 }
          : { stayed: [], stayed_count: 0, shapes: [{ fields: [{}] }], ...put("there") }),
      });
    },
  } as unknown as Partial<Requests>;
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    kinds,
    new Proxy(requests, { get: (has, name) => has[name as keyof Requests] ?? nothing }) as Requests,
    { restored: () => {}, unsaved: () => {} },
  );
  await records.learn("company");
  records.show(["acme"]);
  await settled();
  const at = { kind: "company", id: "acme", column: "own.tier" };
  const news = () =>
    records.hear(records.point(), {
      ...{ known: true, changed: [], many: [], options: true, ...point() },
    } as unknown as News);
  return {
    ...{ records, at, sent, read, values, put, news },
    /** Another one of the team does it, and the page hears of it. */
    async colleague(to: typeof where) {
      put(to);
      news();
      await settled();
    },
  };
}
const remove = (count?: number) =>
  ({
    kind: "company",
    id: "tier",
    remove: { ...(count !== undefined && { count }) },
    saw: {},
  }) as const;

test("what somebody types stays when a colleague deletes the field, and is saved once it is back", async () => {
  const p = await page();
  p.records.type(p.at, "Silver");
  await p.colleague("trash");
  expect(p.records.column(p.at)).toBeUndefined();
  const cell = p.records.cell(p.at);
  expect(cell).toMatchObject({ text: "Silver", state: "refused", problem: "field_gone" });
  expect(p.records.needing()).toEqual([p.at]);
  expect(p.records.columnOnce(p.at)!.label).toBe("Tier");
  expect(p.records.goneField(p.at)).toMatchObject({ kind: "company", field: { id: "tier" } });
  await settled();
  expect(p.records.goneField(p.at)!.by).toEqual({ person: jonas, agent: null });
  expect(p.sent).toEqual([]);

  await p.colleague("there");
  await settled();
  expect(p.records.goneField(p.at)).toBeUndefined();
  expect(p.sent).toEqual(["own.tier Silver"]);
  expect(p.values["own.tier"]).toBe("Silver");
  expect(p.records.needing()).toEqual([]);
});

test("a save that is too late says that the field is deleted, and other fields go on", async () => {
  const p = await page();
  p.put("trash");
  p.records.set(p.at, "Silver");
  p.records.set({ ...p.at, column: "own.size" }, "Large");
  await settled();
  expect(p.records.cell(p.at)).toMatchObject({ text: "Silver", problem: "field_gone" });
  expect(p.values["own.size"]).toBe("Large");
});

test("what was refused before says that its field is deleted since", async () => {
  const p = await page();
  p.records.set(p.at, "Not this");
  await settled();
  expect(p.records.cell(p.at)).toMatchObject({ text: "Not this", problem: "invalid" });
  await p.colleague("trash");
  expect(p.records.cell(p.at)).toMatchObject({ text: "Not this", problem: "field_gone" });
});

test("somebody who only looked at a cell loses nothing, so nothing waits for them", async () => {
  const p = await page();
  p.records.type(p.at, "Gold");
  await p.colleague("trash");
  expect(p.records.needing()).toEqual([]);
  expect(p.records.open("acme")).toEqual([]);
});

test("deleting asks for the count first, says so, and its undo brings the values back", async () => {
  const p = await page();
  const used = { problem: "field_used", records: 1 };
  expect(await p.records.valuesOfField("company", "tier")).toEqual(used);
  expect(await p.records.changeField("old", remove(0))).toEqual(used);
  expect(p.records.column(p.at)).toBeDefined();
  expect(await p.records.changeField("now", remove(1))).toEqual({ field: "own.tier" });
  expect(p.records.column(p.at)).toBeUndefined();
  const said = { did: "field", kind: "company", name: "Tier", key: "own.tier", what: "removed" };
  expect(p.records.acts()).toMatchObject([{ does: "delete", state: "done", what: said }]);
  p.records.undoLast();
  await settled();
  p.news();
  await settled();
  expect(p.records.cell(p.at).text).toBe("Gold");
});

test("a field that was erased is gone for good, and the page knows it once somebody tried", async () => {
  const p = await page();
  p.records.type(p.at, "Silver");
  await p.colleague("trash");
  p.put("gone");
  const back = { kind: "company", id: "tier", restore: true } as const;
  expect(await p.records.changeField("back", back)).toEqual({ problem: "field_unknown" });
  expect(p.records.goneField(p.at)).toMatchObject({ isErased: true });
  expect(p.records.cell(p.at).text).toBe("Silver");
});

test("an undo of a deletion says that somebody erased the field meanwhile", async () => {
  const p = await page();
  await p.records.changeField("now", remove(1));
  await p.colleague("gone");
  p.records.undoLast();
  await settled();
  const [, undo] = p.records.acts();
  expect(undo).toMatchObject({ does: "undo", undone: { stayed: [{ because: "erased" }] } });
  // A field is no record, so nobody asks for it as one.
  expect(p.read.flat()).not.toContain("tier");
});

test("whoever brings back one that is there already is done", async () => {
  const p = await page();
  await p.colleague("trash");
  p.put("there");
  const back = { kind: "company", id: "tier", restore: true } as const;
  expect(await p.records.changeField("back", back)).toEqual({ field: "own.tier" });
});

test("the trash and the counts follow what is there", async () => {
  const p = await page();
  await p.records.learnTrashed("company");
  expect(p.records.trashedFields("company")).toEqual([]);
  await p.colleague("trash");
  expect(p.records.trashedFields("company")).toMatchObject([{ name: "Tier" }]);
  const back = { kind: "company", id: "tier", restore: true } as const;
  await p.records.changeField("back", back);
  expect(p.records.trashedFields("company")).toEqual([]);
  const filled = p.records.filled("company");
  const hide = filled.show();
  await settled();
  expect(filled.get().counted).toEqual({ records: 3, filled: { "own.tier": 1, "own.size": 1 } });
  hide();
});
