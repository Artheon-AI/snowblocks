import { beforeEach, expect, it } from "vitest";

import { createWayBack, keptOf } from "@/features/records/way-back";
import { forgetPlaces, keyFor, wayKeyFor } from "@/features/tabs/storage";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";

const actor = { instance_id: "instance", account_id: "account" };
const member = { workspace_id: "workspace", membership_id: "membership" };
const key = keyFor(actor, member);
const id = "0b9d7c1e-1111-4222-8333-444455556666";
const place = `record-contact-${id}` as const;
const saved = () => sessionStorage.getItem(wayKeyFor(key));
/** The tabs that are open, each with its step. */
const layout = (...ids: string[]) =>
  sessionStorage.setItem(key, JSON.stringify({ tabs: ids.map((it) => ({ id: it, step: it })) }));

beforeEach(() => {
  sessionStorage.clear();
  layout("a");
});

it("knows after a reload where somebody was, and nothing of a tab that is gone", () => {
  const way = createWayBack(key);
  way.kept.spots["a contact"] = { cell: { id, column: "name", row: 4 }, ticked: [id] };
  way.scene("a", place).now.tops["page"] = 300;
  way.save();
  const again = createWayBack(key);
  expect(again.kept.spots["a contact"]?.cell?.row).toBe(4);
  expect(again.scene("a", place).before?.tops).toEqual({ page: 300 });
  // The step shows another record now.
  expect(again.scene("a", "crm-contacts").before).toBeUndefined();
  layout("b");
  again.save();
  expect(createWayBack(key).kept).toMatchObject({ spots: {}, scenes: {} });
});

it("keeps nothing that somebody looked for", () => {
  const way = createWayBack(key);
  way.kept.spots["a contact"] = { found: { search: "Zoë", id, column: "name" } };
  way.save();
  expect(saved()).toContain("a contact");
  expect(saved()).not.toContain("Zoë");

  const records = {
    orderOf: () => ({ get: () => ({ ids: [id], count: 1 }) }),
  } as unknown as RecordsOfPage;
  const where = (value: string[]): Query => ({
    kind: "contact",
    where: [{ field: "owner", is: "is", value }],
  });
  // An ID says nothing. In place of a text there are the records that had it.
  expect(keptOf(records, { query: where([id]) })).toEqual({ query: where([id]) });
  const fixed = { query: { kind: "contact" }, fixed: { ids: [id], count: 1 } };
  expect(keptOf(records, { query: where(["Zoë"]) })).toEqual(fixed);
  expect(keptOf(records, { query: { kind: "contact", search: "Zoë" } })).toEqual(fixed);
});

it("ends with the access to the workspace, also when the page writes once more", () => {
  const way = createWayBack(key);
  way.scene("a", place);
  way.save();
  expect(saved()).not.toBeNull();
  forgetPlaces(actor, []);
  expect(saved()).toBeNull();
  way.save();
  expect(saved()).toBeNull();
});
