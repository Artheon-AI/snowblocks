import { notePlace, pageOf, recordIn, type Place } from "@/lib/place";
import { beforeEach, expect, it } from "vitest";

import {
  activeTab,
  arrive,
  closePeek,
  lastOf,
  move,
  newTab,
  positionOf,
  swap,
  visit,
  type Device,
} from "@/features/tabs/model";
import { keyFor, readDevice, start } from "@/features/tabs/storage";

const actor = { instance_id: "instance", account_id: "account" };
const key = keyFor(actor, { workspace_id: "workspace", membership_id: "membership" });
const tab = (id: string, place: string, back: unknown[] = []) => ({
  ...{ id, step: id, place, back, forward: [] },
});
/** What this window has open, after another version of the app saved these tabs. */
function opened(tabs: unknown[], active: string) {
  sessionStorage.setItem(key, JSON.stringify({ tabs, active }));
  const now = start(key, undefined, undefined);
  return { places: now.tabs.map(({ place }) => place), active: now.active };
}
beforeEach(() => sessionStorage.clear());

it("leaves out a tab that it does not know and keeps the others", () => {
  const all = [tab("a", "home"), tab("b", "from-a-newer-version"), tab("c", "crm-contacts")];
  expect(opened(all, "c")).toEqual({ places: ["home", "crm-contacts"], active: "c" });
  // The one after it is open now, or the last one.
  expect(opened(all, "b")).toEqual({ places: ["home", "crm-contacts"], active: "c" });
  expect(opened(all.slice(0, 2), "b")).toEqual({ places: ["home"], active: "a" });
  expect(opened([all[1], null, "nothing"], "b").places).toEqual(["home"]);
});

it("keeps a record as a place, and leaves out one of a kind that it does not know", () => {
  const id = "0b9d7c1e-1111-4222-8333-444455556666";
  const all = [
    tab("a", `record-contact-${id}`),
    tab("b", `record-company-${id}`),
    tab("c", `record-planet-${id}`),
    tab("d", "record-contact-nora"),
  ];
  expect(opened(all, "b")).toEqual({
    places: [`record-contact-${id}`, `record-company-${id}`],
    active: "b",
  });
});

it("keeps the record that is open beside a table, and none beside another page", () => {
  const place = "record-contact-0b9d7c1e-1111-4222-8333-444455556666";
  const read = (over: string, peek: unknown) => {
    sessionStorage.setItem(
      key,
      JSON.stringify({ tabs: [{ ...tab("a", over), peek }], active: "a" }),
    );
    return start(key, undefined, undefined).tabs[0]!.peek;
  };
  expect(read("crm-contacts", place)).toBe(place);
  expect(read("home", place)).toBeUndefined();
  expect(read("crm-contacts", "home")).toBeUndefined();
  // Once it could also be in the middle of the window.
  expect(read("crm-contacts", { place, as: "center" })).toBe(place);
  expect(read("home", { place, as: "side" })).toBeUndefined();
});

it("leaves out a step back to a place that it does not know", () => {
  const steps = [
    { step: "1", place: "home" },
    { step: "2", place: "from-a-newer-version" },
  ];
  sessionStorage.setItem(
    key,
    JSON.stringify({ tabs: [tab("a", "crm-contacts", steps)], active: "a" }),
  );
  expect(start(key, undefined, undefined).tabs[0]!.back).toEqual([{ step: "1", place: "home" }]);
});

it("keeps the width of a record beside a page, unless it is no width for one", () => {
  const read = (besideWidth: unknown) => readDevice({ besideWidth } as Partial<Device>).besideWidth;
  expect([384, 720].map(read)).toEqual([384, 720]);
  for (const wrong of [383, 721, 500.5, "500", null]) expect(read(wrong)).toBeUndefined();
});

it("keeps what somebody made of a table, as far as it can be read", () => {
  const read = (tables: unknown) => readDevice({ tables } as Partial<Device>).tables;
  const columns = [
    { name: "name", width: 240.4 },
    { name: "status", width: 5 },
  ];
  const sort = [
    { field: "main_company", descending: true },
    { field: "name", descending: false },
  ];
  expect(read({ contact: { columns, sort } })).toEqual({
    contact: {
      columns: [
        { name: "name", width: 240 },
        { name: "status", width: 72 },
      ],
      sort,
    },
  });
  const broken = [null, { name: 1, width: 100 }, { name: "owner" }, columns[0], columns[0]];
  expect(read({ contact: { columns: broken, sort: "name" }, company: null })).toEqual({
    contact: { columns: [{ name: "name", width: 240 }] },
    company: {},
  });
  // Once a table had one order, and in no special order it stays.
  expect(read({ contact: { sort: sort[0] } })).toEqual({ contact: { sort: [sort[0]] } });
  expect(read({ contact: { sort: [] } })).toEqual({ contact: { sort: [] } });
  // Nothing at all on a card is a choice, and a field of another version stays for that one.
  expect(read({ deal: { card: [] } })).toEqual({ deal: { card: [] } });
  expect(read({ deal: { card: ["value", 1, "later"] } })).toEqual({
    deal: { card: ["value", "later"] },
  });
  expect(read({ deal: { card: "value" } })).toEqual({ deal: {} });
  // Once somebody could choose here how a record opens.
  expect(read({ contact: { opens: "page", sort } })).toEqual({ contact: { sort } });
  for (const nothing of [undefined, null, [], "tables"]) expect(read(nothing)).toEqual({});
});

const contact = (id: string) => `record-contact-${id}` as const;
const contacts = () => {
  const tab = newTab("crm-contacts");
  return { tabs: [tab], active: tab.id };
};

it("leaves no step for a record that somebody went on from", () => {
  const opened = visit(contacts(), { place: "crm-contacts", peek: contact("a") });
  const beside = ["b", "c", "d"].reduce((now, id) => swap(now, { peek: contact(id) }), opened);
  expect(activeTab(beside).peek).toBe(contact("d"));
  // One step back is the table, however many they went through.
  expect(activeTab(beside).back).toEqual(activeTab(opened).back);
  expect(activeTab(beside).step).toBe(activeTab(opened).step);
  const page = visit(beside, { place: contact("d"), isOpened: true });
  const next = activeTab(swap(page, { place: contact("e") }));
  expect(next.place).toBe(contact("e"));
  expect(next.back[0]).toMatchObject({ place: "crm-contacts", peek: contact("d") });
  expect(move(next, "back", 1)).toMatchObject({ place: "crm-contacts", peek: contact("d") });
});

it("closes the record beside a page without another step", () => {
  const table = contacts();
  const closed = closePeek(visit(table, { place: "crm-contacts", peek: contact("a") }));
  expect(activeTab(closed)).toMatchObject({ step: activeTab(table).step, back: [] });
  // Whoever came with an address had no such page before.
  const linked = closePeek(visit(table, { place: contact("a"), peek: contact("b") }));
  expect(activeTab(linked).place).toBe(contact("a"));
  expect(activeTab(linked).peek).toBeUndefined();
});

it("says of a page whether somebody opened it from the step before, also after a reload", () => {
  const member = { workspace_id: "workspace", membership_id: "membership" };
  const page = visit(contacts(), { place: contact("a"), isOpened: true });
  sessionStorage.setItem(key, JSON.stringify(page));
  const id = "0b9d7c1e-1111-4222-8333-444455556666";
  const read = activeTab(start(key, { place: contact(id) }, positionOf(activeTab(page), member)));
  expect(read.isOpened).toBe(true);
  expect(activeTab(visit(page, { place: contact(id) })).isOpened).toBeUndefined();
});

it("shows what an entry of the browser says, once its step went on to another record", () => {
  const member = { workspace_id: "workspace", membership_id: "membership" };
  const first = visit(contacts(), { place: contact("a"), isOpened: true });
  const position = positionOf(activeTab(first), member);
  const next = swap(first, { place: contact("b") });
  const back = { ...next, tabs: next.tabs.map((tab) => move(tab, "back", 1)) };
  expect(activeTab(arrive(back, { place: contact("a") }, position)).place).toBe(contact("a"));
});

it("leads to the view of a page that somebody had open last in this tab", () => {
  const way = { tabs: [newTab("crm-deals-won")], active: "" };
  way.active = way.tabs[0]!.id;
  const home = visit(way, { place: "home" });
  expect(lastOf(activeTab(home), "crm-deals")).toBe("crm-deals-won");
  const lost = visit(home, { place: "crm-deals-lost" });
  expect(lastOf(activeTab(visit(lost, { place: "home" })), "crm-deals")).toBe("crm-deals-lost");
  expect(lastOf(newTab("home"), "crm-deals")).toBe("crm-deals");
  // A note is no view, so whoever goes to all of them again does not land in one.
  const note = notePlace("0b9d7c1e-1111-4222-8333-444455556666");
  const read = visit(way, { place: note });
  expect(lastOf(activeTab(visit(read, { place: "home" })), "crm-notes")).toBe("crm-notes");
});

it("keeps the page with all notes by the note that is open there", () => {
  const note = "record-note-0b9d7c1e-1111-4222-8333-444455556666";
  const all = [tab("a", note), tab("b", "crm-notes"), tab("c", "record-note-nora")];
  expect(opened(all, "a")).toEqual({ places: [note, "crm-notes"], active: "a" });
  expect([pageOf(note as Place), recordIn(note)]).toEqual(["crm-notes", undefined]);
});
