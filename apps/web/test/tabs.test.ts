import { beforeEach, expect, it } from "vitest";

import { keyFor, start } from "@/features/tabs/storage";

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
