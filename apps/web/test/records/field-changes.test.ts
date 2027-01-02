import { expect, test } from "vitest";

import { kinds } from "../../src/features/native-blocks/crm/kinds";
import { createRecords } from "../../src/sync/records/records";
import type { Field, FieldChange, Problem, Requests } from "../../src/sync/records/types";
import { own } from "../own-fields";

const settled = () => new Promise((done) => setTimeout(done));

/** A page over a server that has the fields of companies, and does each operation once. */
async function page() {
  let revision = 1;
  let all: Field[] = [];
  const answers = new Map<string, object>();
  const asked: string[] = [];
  let isDeaf = false;
  let refuses: Problem | undefined;
  const point = () => ({ revision, mark: `mark-${String(revision)}` });
  function apply(change: FieldChange) {
    revision++;
    if ("add" in change) {
      const { name, type, ask } = change.add;
      all = [...all, { ...own(type, name), ask }];
      return { field: `own.${type}`, ...point() };
    }
    const says = "edit" in change ? (change.edit as object) : {};
    all = all.map((one) => (one.id === change.id ? { ...one, ...says } : one));
    return { field: all.find(({ id }) => id === change.id)!.field, ...point() };
  }
  const requests = {
    trashedFields: () => Promise.resolve([]),
    countedFields: () => Promise.resolve({ records: 0, filled: {} }),
    fields: () => Promise.resolve(all),
    field(operation: string, change: FieldChange) {
      asked.push(operation);
      if (refuses) return Promise.resolve({ problem: refuses });
      if (!answers.has(operation)) answers.set(operation, apply(change));
      return Promise.resolve(isDeaf ? undefined : answers.get(operation));
    },
    undo(operation: string) {
      asked.push(operation);
      revision++;
      all = all.slice(0, -1);
      const shapes = [{ fields: [{}] }];
      return Promise.resolve({
        ...{ undo: operation, changes: 1, records: 0, left: 0, stayed: [], stayed_count: 0 },
        ...{ linked: [], people: [], shapes, ...point() },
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
  return {
    ...{ records, asked },
    names: () => records.fields("company")!.map(({ name }) => name),
    deaf: (is: boolean) => void (isDeaf = is),
    refuse: (why?: Problem) => void (refuses = why),
  };
}
const tier: FieldChange = {
  kind: "company",
  add: { name: "Tier", type: "choice", ask: false, options: [] },
};

test("a field is there once its change is answered, and ⌘Z takes it away", async () => {
  const p = await page();
  expect(await p.records.changeField("one", tier)).toEqual({ field: "own.choice" });
  expect(p.names()).toEqual(["Tier"]);
  // Whoever added it sees it, so nothing has to say so.
  expect(p.records.acts()).toEqual([]);
  expect(p.records.undoLast()).toBe(true);
  await settled();
  const said = { did: "field", kind: "company", name: "Tier", what: "added" };
  expect(p.records.acts()).toMatchObject([{ does: "undo", state: "done", what: said }]);
  // "Undo" in its message brings it back, and nothing before it was done here.
  expect(p.records.undoLast()).toBe(false);
});

test("a lost answer is asked for again with the same operation, and adds one field", async () => {
  const p = await page();
  p.deaf(true);
  expect(await p.records.changeField("one", tier)).toBeUndefined();
  expect(p.records.undoLast()).toBe(false);
  p.deaf(false);
  expect(await p.records.changeField("one", tier)).toEqual({ field: "own.choice" });
  expect(p.names()).toEqual(["Tier"]);
  expect(p.asked).toEqual(["one", "one"]);
});

test("a refused change is no step, and the page knows what is there by now", async () => {
  const p = await page();
  await p.records.changeField("one", tier);
  p.refuse("field_name_taken");
  const change = {
    kind: "company",
    id: "id-choice",
    edit: { name: "Size" },
    saw: { name: "Tier" },
  };
  expect(await p.records.changeField("two", change)).toEqual({ problem: "field_name_taken" });
  p.refuse();
  await p.records.changeField("three", change);
  expect(p.names()).toEqual(["Size"]);
  p.records.undoLast();
  expect(p.records.acts().at(-1)!.what).toMatchObject({ name: "Size", what: "edited" });
});
