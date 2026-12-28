import { beforeEach, expect, it } from "vitest";

import { activeTab, newTab, swap, visit, type Device, type Tabs } from "@/features/tabs/model";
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

it("keeps the record that is open over a table, and none over another page", () => {
  const place = "record-contact-0b9d7c1e-1111-4222-8333-444455556666";
  const read = (over: string, peek: unknown) => {
    sessionStorage.setItem(
      key,
      JSON.stringify({ tabs: [{ ...tab("a", over), peek }], active: "a" }),
    );
    return start(key, undefined, undefined).tabs[0]!.peek;
  };
  expect(read("crm-contacts", { place, as: "center" })).toEqual({ place, as: "center" });
  expect(read("crm-contacts", { place, as: "above" })).toEqual({ place, as: "side" });
  expect(read("home", { place, as: "side" })).toBeUndefined();
  expect(read("crm-contacts", { place: "home", as: "side" })).toBeUndefined();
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
  expect(read({ contact: { opens: "page" }, company: { opens: "above" } })).toEqual({
    ...{ contact: { opens: "page" }, company: {} },
  });
  for (const nothing of [undefined, null, [], "tables"]) expect(read(nothing)).toEqual({});
});

it("leaves no step for a record that the keys only passed", () => {
  const over = (id: string) => ({ place: `record-contact-${id}`, as: "side" }) as const;
  const tab = newTab("crm-contacts");
  const table: Tabs = { tabs: [tab], active: tab.id };
  const opened = visit(table, "crm-contacts", over("a"));
  const passed = ["b", "c", "d"].reduce((now, id) => swap(now, over(id)), opened);
  expect(activeTab(passed).peek).toEqual(over("d"));
  // One step back is the table, however many they passed.
  expect(activeTab(passed).back).toEqual(activeTab(opened).back);
  expect(activeTab(passed).step).toBe(activeTab(opened).step);
  expect(activeTab(visit(passed, "crm-contacts", over("e"))).back[0]!.peek).toEqual(over("d"));
});
