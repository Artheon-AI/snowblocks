import { afterEach, beforeEach, expect, it } from "vitest";

import { allLeft, forgetLeft, forgetWritings, writingsOf } from "../../src/sync/records/writings";
import type { KeptWriting } from "../../src/sync/records/writing";

const keptOf = (account_id: string, workspace_id: string, membership_id: string) =>
  writingsOf({ actor: { instance_id: "one", account_id }, workspace_id, membership_id } as never);
const text = (id: string, mine: string) =>
  ({ id, own: { text: { base: "", saved: "", mine } } }) as unknown as KeptWriting;
const north = keptOf("nora", "north", "first");
const south = keptOf("nora", "south", "second");
const isNorth = ({ workspace_id }: { workspace_id: string }) => workspace_id === "north";

beforeEach(() => {
  north.set(text("n", "in North"));
  south.set(text("s", "in South"));
});
afterEach(() => {
  forgetLeft();
  sessionStorage.clear();
});

it("shows what waited in a tab once more when the access ended before the page opened", () => {
  forgetWritings(isNorth, "access ended");
  expect(allLeft()).toEqual([
    {
      ...{ instance_id: "one", account_id: "nora", workspace_id: "north" },
      ...{ id: "n", texts: { text: "in North" } },
    },
  ]);
  expect(north.all()).toEqual([]);
  expect(south.all()).toHaveLength(1);
});

it("keeps it for the same account after signing out, and shows it to nobody else", () => {
  forgetWritings(() => true, "signed out");
  expect(allLeft()).toEqual([]);
  expect(north.all()).toEqual([text("n", "in North")]);
  expect(keptOf("felix", "north", "third").all()).toEqual([]);
});

it("forgets all of it with its person", () => {
  forgetWritings(() => true, undefined);
  expect(allLeft()).toEqual([]);
  expect([...north.all(), ...south.all()]).toEqual([]);
});
