import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { companies } from "../../src/features/native-blocks/crm/companies";
import { contacts } from "../../src/features/native-blocks/crm/contacts";
import { createRecords } from "../../src/sync/records/records";
import { page, settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

test("a company that changes is read again while one of its contacts is in sight", async () => {
  const mark = "one";
  let revision = 1;
  const company = { kind: "company", id: "berg", version: 1, name: "Berg" };
  const contact = {
    ...{ kind: "contact", id: "ada", version: 1, name: "Ada" },
    companies: [{ id: "berg", job_title: "Adviser" }],
  };
  const asked: string[][] = [];
  const unused = () => Promise.resolve(undefined);
  const records = createRecords(
    [contacts],
    {
      ...{
        ids: unused,
        hits: unused,
        board: unused,
        column: unused,
        save: unused,
        history: unused,
        list: unused,
        fields: unused,
        similar: unused,
        large: () => Promise.resolve(undefined),
        job: () => Promise.resolve(undefined),
        stopJob: () => Promise.resolve(undefined),
        add: unused,
        ...{ move: () => Promise.resolve(undefined), undo: () => Promise.resolve(undefined) },
        change: () => Promise.resolve(undefined),
        erase: () => Promise.resolve(undefined),
        run: () => Promise.resolve(undefined),
        option: () => Promise.resolve(undefined),
        field: () => Promise.resolve(undefined),
        keepRun: () => Promise.resolve(undefined),
        trashedFields: () => Promise.resolve(undefined),
        countedFields: () => Promise.resolve(undefined),
        mentions: () => Promise.resolve(undefined),
        stays: () => Promise.resolve(undefined),
        subjects: () => Promise.resolve(undefined),
        put: () => Promise.resolve(undefined),
      },
      read: (ids) => {
        asked.push(ids);
        const all = [contact, company].filter(({ id }) => ids.includes(id));
        const linked = ids.includes("ada") ? [{ ...company }] : [];
        return Promise.resolve({ revision, mark, records: all, linked, people: [] });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  const leave = records.show(["ada"]);
  await settled();
  expect(records.get("berg")!.name).toBe("Berg");
  const told = vi.fn();
  records.watch("berg", told);
  const change = async (name: string) => {
    revision++;
    Object.assign(company, { name, version: company.version + 1 });
    const changed = [{ kind: "company", id: "berg" }];
    records.hear(records.point(), { revision, mark, known: true, changed, many: [] });
    await settled();
  };
  await change("Berg Studio");
  expect(records.get("berg")!.name).toBe("Berg Studio");
  expect([asked, told.mock.calls.length]).toEqual([[["ada"], ["berg"]], 1]);
  // Nobody looks at any contact of it any more.
  leave();
  await change("Berg Office");
  expect(asked.length).toBe(2);
});

test("what a company says about its deals is read again after one of them changed", async () => {
  let revision = 1;
  const company = { kind: "company", id: "berg", version: 1, name: "Berg", open_deals: "900" };
  const unused = () => Promise.resolve(undefined);
  const records = createRecords(
    [companies, contacts],
    {
      ...{
        ids: unused,
        hits: unused,
        board: unused,
        column: unused,
        save: unused,
        history: unused,
      },
      ...{ list: unused, fields: unused, similar: unused, add: unused, move: unused, undo: unused },
      ...{
        change: unused,
        erase: unused,
        run: unused,
        keepRun: unused,
        large: unused,
        job: unused,
        stopJob: unused,
        trashedFields: unused,
        countedFields: unused,
        option: unused,
        field: unused,
        mentions: unused,
        stays: unused,
        subjects: unused,
        put: unused,
      },
      read: ([id]) => {
        // A record to which another one leads comes without what is worked out for it.
        const { open_deals: _, ...linked } = company;
        const ada = {
          kind: "contact",
          id: "ada",
          version: 1,
          name: "Ada",
          companies: [{ id: "berg" }],
        };
        const all =
          id === "ada"
            ? { records: [ada], linked: [linked], people: [] }
            : { records: [{ ...company }], linked: [], people: [] };
        return Promise.resolve({ revision, mark: "one", ...all });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show(["berg"]);
  await settled();
  revision++;
  // The company did not change, so it keeps its version.
  company.open_deals = "2400";
  const changed = [{ kind: "deal", id: "pilot" }];
  records.hear(records.point(), { revision, mark: "one", known: true, changed, many: [] });
  await settled();
  expect(records.get("berg")).toMatchObject({ version: 1, open_deals: "2400" });
  // Somebody looks at a contact of it, whose answer has less of the company.
  records.show(["ada"]);
  await settled();
  expect(records.get("ada")).toBeDefined();
  expect(records.get("berg")).toMatchObject({ open_deals: "2400" });
});

/** Runs the list again while its answer is held, and lets a later read overtake it. */
async function overtaken(p: ReturnType<typeof page>, act: () => void) {
  await p.open();
  p.records.show(["id-0"]);
  p.other("id-0", "name", "Ada One");
  await p.news();
  p.hold();
  await wait(2000);
  expect(p.asked.list).toBe(2);
  act();
  await p.news();
  await p.release();
}
test("an older answer never replaces a newer one", async () => {
  const p = page();
  await overtaken(p, () => p.other("id-0", "name", "Ada Two"));
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada Two");
});

test("a record that is gone stays gone, also for an answer from before", async () => {
  const p = page();
  await overtaken(p, () => p.remove("id-0"));
  expect(p.records.get("id-0")).toBeUndefined();
});

test("news of many changes reads only what is in sight, the rest when it comes into sight", async () => {
  const p = page(300);
  await p.open();
  const ids = p.list.get().ids;
  expect([p.asked.list, p.asked.ids, ids.length]).toEqual([1, 1, 300]);
  let hide = p.records.show(ids.slice(0, 120));
  await settled();
  // The first 50 came with the list.
  expect(p.asked.read.map((r) => r.length)).toEqual([70]);
  for (const id of ids) p.other(id, "name", `New ${id}`);
  await p.news(true);
  expect(p.asked.read.slice(1).map((r) => r.length)).toEqual([100, 20]);
  await p.news(true);
  expect(p.asked.read.length).toBe(3);
  hide();
  hide = p.records.show(ids.slice(110, 130));
  await settled();
  expect(p.asked.read[3]!.length).toBe(10);
  expect(p.records.cell(p.at(ids[125]!)).text).toBe(`New ${ids[125]!}`);
  hide();
});

test("what changed out of sight is not there until somebody looks at it", async () => {
  const p = page();
  await p.open();
  const leave = p.records.show(["id-0"]);
  p.records.show(["id-1"]);
  await settled();
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada King");
  leave();
  p.remove("id-0");
  p.other("id-1", "name", "Bea Berg");
  await p.news();
  expect(p.records.get("id-0")).toBeUndefined();
  expect(p.records.get("id-1")!.name).toBe("Bea Berg");
  // Nothing happened to this one.
  expect(p.records.get("id-2")!.name).toBe("Cy Moss");
  p.records.show(["id-0"]);
  await settled();
  expect(p.records.isMissing("id-0")).toBe(true);
});

test("what happened to a record is let go a while after nobody looks at it", async () => {
  const p = page();
  const about = { kind: "contact", id: "id-0" };
  const timeline = p.records.timeline(about);
  const hide = timeline.show();
  await wait(70_000);
  expect(p.records.timeline(about)).toBe(timeline);
  hide();
  await wait(50_000);
  expect(p.records.timeline(about)).toBe(timeline);
  await wait(20_000);
  expect(p.records.timeline(about)).not.toBe(timeline);
});
