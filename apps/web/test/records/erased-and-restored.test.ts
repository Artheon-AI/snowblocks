import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { contacts } from "../../src/features/native-blocks/crm/contacts";
import { createRecords } from "../../src/sync/records/records";
import { page, settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

test("a restored database starts anew, and unsaved text stays with its person", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1", "id-2"]);
  const copy = p.copy();
  await p.edit("id-2", "name", "Cy Saved");
  p.other("id-1", "name", "Bea Gone");
  await p.news();
  p.records.type(p.at("id-0"), "Ada Typed");
  p.offline(true);
  await p.edit("id-1", "main_email", "bea@new.example");
  p.restore(copy);
  p.offline(false);
  await p.news();
  await wait(0);
  expect(p.heard.restored).toBe(1);
  const texts = ["id-0", "id-1", "id-2"].map((id) => p.records.get(id)!.name);
  expect(texts).toEqual(["Ada King", "Bea Long", "Cy Moss"]);
  // Also what they had not left yet, because the page closes the cell.
  const [typed, sent] = [p.at("id-0"), p.at("id-1", "main_email")];
  const kept = { state: "refused", problem: "restored" };
  expect(p.records.cell(typed)).toMatchObject({ text: "Ada Typed", ...kept });
  expect(p.records.cell(sent)).toMatchObject({ text: "bea@new.example", ...kept });
  // Nothing goes there by itself.
  await p.news();
  await wait(60_000);
  expect(p.saved("id-1")!.main_email).toBe("bea.long@example.com");
  expect(p.saved("id-0")!.name).toBe("Ada King");
  for (const at of [typed, sent]) {
    p.records.keepMine(at);
    await settled();
  }
  expect(p.saved("id-0")!.name).toBe("Ada Typed");
  expect(p.saved("id-1")!.main_email).toBe("bea@new.example");
});

test.each(["read", "saved"])(
  "a copy from after the last news shows, whatever the page %s since",
  async (did) => {
    const p = page();
    await p.open();
    p.records.show(["id-0"]);
    const earlier = await p.news();
    p.other("id-1", "name", "Bea Berg");
    const copy = p.copy();
    // Then only the save itself is answered, and not the read after it.
    if (did === "saved") p.hold();
    await p.edit("id-0", "name", "Ada Gone");
    expect(p.records.cell(p.at("id-0")).text).toBe("Ada Gone");
    await p.news(false, earlier);
    p.restore(copy);
    // The other history gets as far as the first one was.
    p.other("id-0", "name", "Ada Berg");
    await p.news();
    if (did === "saved") await p.release();
    await wait(0);
    expect(p.heard.restored).toBe(1);
    expect(p.records.cell(p.at("id-0")).text).toBe("Ada Berg");
  },
);

test("an answer from before a restore changes nothing after it", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0"]);
  const copy = p.copy();
  p.other("id-0", "name", "Ada Gone");
  p.hold();
  await p.news();
  p.restore(copy);
  const point = p.records.point();
  p.records.hear(point, {
    ...{ revision: 2, mark: "second 2", known: false },
    changed: [],
    many: [],
  });
  await settled();
  await p.release();
  await wait(0);
  expect(p.records.cell(p.at("id-0")).text).toBe("Ada King");
});

test("whoever was erased is in no list, act or cell of the page any more", async () => {
  const p = page();
  await p.open();
  const trash = p.records.list({ kind: "contact", trash: true });
  trash.show();
  const ada = { kind: "contact", id: "id-0" };
  p.records.delete(ada);
  p.records.type(p.at("id-0"), "Ada Lovelace");
  await p.news();
  await wait(5000);
  expect(trash.get().ids).toEqual(["id-0"]);
  p.records.erase(ada);
  await settled();
  expect(p.records.isMissing("id-0")).toBe(true);
  expect(trash.get()).toMatchObject({ ids: [], count: 0 });
  expect(p.records.acts().map(({ does }) => does)).toEqual(["erase"]);
  expect([p.records.undoLast(), p.heard.unsaved]).toEqual([false, 0]);
});

test("an undo right after an erase takes back nothing that was before it", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1"]);
  await settled();
  const bea = { kind: "contact", id: "id-1" };
  p.records.delete(bea);
  const ada = { kind: "contact", id: "id-0" };
  p.records.delete(ada);
  await wait(0);
  p.records.erase(ada);
  expect(p.records.undoLast()).toBe(false);
  await wait(0);
  expect(p.records.undoLast()).toBe(false);
  expect(p.records.acts().map(({ does }) => does)).toEqual(["delete", "erase"]);
  // What they do from here on goes back as always.
  p.records.delete({ kind: "contact", id: "id-2" });
  await wait(0);
  expect([p.records.undoLast(), p.records.undoLast()]).toEqual([true, false]);
  await wait(0);
});

test("whoever a colleague erased leaves only what this person typed", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1"]);
  await settled();
  p.records.type(p.at("id-0"), "Ada Typed");
  // A cell that is only open has nothing of theirs.
  p.records.type(p.at("id-0", "main_email"), "ada.king@example.com");
  p.offline(true);
  await p.edit("id-1", "name", "Bea Sent");
  p.offline(false);
  ["id-0", "id-1"].forEach(p.remove);
  await p.news();
  await wait(5000);
  const cells = () => [p.at("id-0"), p.at("id-1")].map((at) => p.records.cell(at));
  expect(cells()).toMatchObject([
    { text: "Ada Typed", saved: "" },
    { text: "Bea Sent", saved: "", state: "refused", problem: "missing" },
  ]);
  expect(p.records.cell(p.at("id-0", "main_email")).text).toBe("");
  const names = () => [p.at("id-0"), p.at("id-1")].map(p.records.nameOf);
  expect(names()).toEqual(["An erased contact", "An erased contact"]);
  // Until the page reads them anew it goes by what it kept.
  const copy = p.copy();
  p.other("id-2", "name", "Cy Berg");
  await p.news();
  p.restore(copy);
  p.hold();
  await p.news();
  expect(names().map((name) => name || "nothing")).toEqual(["nothing", "nothing"]);
});

test("an answer from before somebody was erased does not bring them back", async () => {
  const p = page();
  await p.open();
  const timeline = p.records.timeline({ kind: "contact", id: "id-1" });
  p.other("id-1", "name", "Bea Secret");
  await p.news();
  p.records.show(["id-1"]);
  await settled();
  p.hold();
  timeline.show();
  void p.records.find("contact", "");
  await wait(0);
  // The page learns that they are gone, and only then come the answers from before.
  const old = p.later();
  ["id-0", "id-1"].forEach(p.remove);
  await p.news();
  await p.release();
  expect(p.records.isMissing("id-1")).toBe(true);
  await old();
  expect(p.records.get("id-0")).toBeUndefined();
  expect(JSON.stringify(timeline.get().entries ?? [])).not.toContain("Secret");
});

test("a refused edit names nobody who was erased, and no trash that they left", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-2"]);
  const has = { kind: "contact", id: "id-1", name: "Bea Long" };
  p.refuse({ problem: "taken", has });
  await p.edit("id-0", "main_email", "bea.long@example.com");
  expect(p.records.cell(p.at("id-0", "main_email"))).toMatchObject({ has: "Bea Long" });
  p.remove("id-1");
  p.refuse({ problem: "trashed" });
  await p.edit("id-2", "name", "Cy Typed");
  expect(p.records.cell(p.at("id-2")).problem).toBe("trashed");
  p.remove("id-2");
  await p.news();
  const cell = p.records.cell(p.at("id-0", "main_email"));
  expect(cell).toMatchObject({ state: "refused", problem: "taken" });
  expect(cell.has).toBeUndefined();
  expect(p.records.cell(p.at("id-2"))).toMatchObject({ text: "Cy Typed", problem: "missing" });
});

test("what the trash refused is saved once somebody brings the record back", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-2"]);
  await settled();
  p.records.deleteAll([{ kind: "contact", id: "id-2" }], "contacts");
  await wait(0);
  await p.news();
  p.refuse({ problem: "trashed" });
  await p.edit("id-2", "main_email", "cy@typed.example");
  expect(p.records.cell(p.at("id-2", "main_email")).problem).toBe("trashed");
  p.refuse(undefined);
  p.records.restore({ kind: "contact", id: "id-2" });
  await wait(0);
  await p.news();
  expect(p.records.cell(p.at("id-2", "main_email")).state).toBeUndefined();
  expect(p.saved("id-2")?.main_email).toBe("cy@typed.example");
});

test("a job title stays with its person when the record or its company is gone", async () => {
  const p = page();
  await p.open();
  const title = (id: string) => p.at(id, "companies.job_title");
  p.link("id-0", { id: "berg", job_title: "CEO" });
  await p.news();
  p.records.show(["id-0", "id-1"]);
  await settled();
  p.records.type(title("id-0"), "Chair");
  p.remove("id-0");
  await p.news();
  p.records.leave(title("id-0"));
  expect(p.records.cell(title("id-0"))).toMatchObject({ text: "Chair", problem: "missing" });
  // Nobody knew yet that this one is at no company.
  p.records.show([]);
  p.other("id-2", "name", "Cy Berg");
  await p.news();
  p.records.type(title("id-2"), "Adviser");
  p.records.leave(title("id-2"));
  await wait(0);
  p.records.show(["id-2"]);
  await settled();
  expect(p.records.cell(title("id-2"))).toMatchObject({ text: "Adviser", problem: "nowhere" });
  expect(p.records.needing()).toEqual([title("id-0"), title("id-2")]);
});

test("an undo says nothing of whoever was erased since", async () => {
  const p = page();
  await p.open();
  p.records.show(["id-0", "id-1", "id-2"]);
  const stayed = (id: string, has?: string) => ({
    ...{ kind: "contact", id, field: "emails", because: "taken" as const },
    ...{ want: "a@x.example", now: null },
    has: has ? { kind: "contact", id: has, name: p.saved(has)!.name } : null,
  });
  p.stays.push(stayed("id-1"), stayed("id-2", "id-1"), stayed("id-2"));
  p.records.delete({ kind: "contact", id: "id-0" });
  await settled();
  p.records.undoLast();
  await settled();
  const undone = () => p.records.acts().at(-1)!.undone!;
  expect([undone().stayed_count, undone().linked]).toEqual([3, []]);
  p.remove("id-1");
  await p.news();
  // That an address did not come back is true all the same.
  const left = { id: "id-2", want: "a@x.example", has: null };
  expect(undone()).toMatchObject({ stayed: [left, left], stayed_count: 2 });
  expect(JSON.stringify(undone())).not.toContain("Bea");
});

test("a company that was erased can be replaced, although its contact is no newer", async () => {
  let revision = 1;
  let isErased = false;
  const company = { kind: "company", id: "berg", version: 1, name: "Berg" };
  const contact = { kind: "contact", id: "ada", version: 1, name: "Ada" };
  const nothing = () => Promise.resolve(undefined);
  const records = createRecords(
    [contacts],
    {
      ...{
        ids: nothing,
        hits: nothing,
        board: nothing,
        column: nothing,
        save: nothing,
        history: nothing,
        list: nothing,
        fields: nothing,
      },
      ...{
        similar: nothing,
        add: nothing,
        move: nothing,
        undo: nothing,
        change: nothing,
        erase: nothing,
        run: nothing,
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        put: nothing,
      },
      read(ids) {
        const ada = { ...contact, ...(!isErased && { companies: [{ id: "berg" }] }) };
        const all = [ada, ...(isErased ? [] : [company])].filter(({ id }) => ids.includes(id));
        return Promise.resolve({ revision, mark: "one", records: all, linked: [], people: [] });
      },
    },
    { restored: () => {}, unsaved: () => {} },
  );
  records.show(["ada"]);
  await settled();
  [revision, isErased] = [2, true];
  const changed = [{ kind: "company", id: "berg" }];
  records.hear(records.point(), { revision, mark: "one", known: true, changed, many: [] });
  await settled();
  expect(records.isMissing("berg")).toBe(true);
  expect(records.get("ada")).toEqual(contact);
});

test("what was asked before a restore is asked for again after it", async () => {
  const p = page();
  await p.open();
  const copy = p.copy();
  p.other("id-0", "name", "Ada Gone");
  p.hold();
  const found = p.records.find("contact", "Ada");
  const add = { kind: "contact", id: "new", add: { first_name: "Dee" } };
  const added = p.records.add("operation", [add]);
  const point = p.records.point();
  p.restore(copy);
  p.records.hear(point, {
    ...{ revision: 2, mark: "second 2", known: false },
    ...{ changed: [], many: [] },
  });
  await p.release();
  expect([await found, await added]).toEqual([undefined, undefined]);
  expect(p.records.acts()).toEqual([]);
  expect(p.records.get("id-0")?.name).not.toBe("Ada Gone");
});
