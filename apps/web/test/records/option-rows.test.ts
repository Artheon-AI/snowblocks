import { expect, it } from "vitest";

import {
  doubles,
  draftOf,
  freshRow,
  isChanged,
  merged,
  sentRows,
  type Draft,
  type Row,
} from "@/features/records/options/rows";
import { optionName } from "@/sync/records/option-name";
import type { SeenOption } from "@/sync/records/types";

const option = (name: string, colour = "blue"): SeenOption => ({
  id: name.toLowerCase(),
  name,
  colour,
});
const [gold, silver, bronze] = [option("Gold"), option("Silver"), option("Bronze")];
const names = ({ rows }: Draft) => rows.map(({ name }) => name);
const change = (draft: Draft, id: string, says: Partial<Row>): Draft => ({
  ...draft,
  rows: draft.rows.map((row) => (row.id === id ? { ...row, ...says } : row)),
});
const more = (draft: Draft, at: number, name: string): Draft => ({
  ...draft,
  rows: draft.rows.toSpliced(at, 0, freshRow(at, name)),
});

it("compares names without capitals, accents and extra spaces", () => {
  expect(optionName("  Vyšší \t úroveň ")).toBe(optionName("VYSSI UROVEN"));
  expect(optionName("Straße")).not.toBe(optionName("Strasse"));
  expect(optionName("Gold")).not.toBe(optionName("Gold 2"));
});

it("sends every option in its order, and says which ones go", () => {
  const draft = more(draftOf([gold, silver, bronze]), 1, "  Top  level ");
  const { rows } = draft;
  const sent = sentRows({
    ...draft,
    rows: [...rows.filter(({ id }) => id !== "bronze"), freshRow(4)],
    going: [{ ...bronze, to: "gold" }],
  });
  expect(sent).toEqual([
    gold,
    { id: rows[1]!.id, name: "Top level", colour: "blue", new: true },
    silver,
    { ...bronze, remove: { to: "gold" } },
  ]);
});

it("knows whether anything is to change", () => {
  const draft = draftOf([gold, silver]);
  expect(isChanged(draft)).toBe(false);
  expect(isChanged(more(draft, 2, " "))).toBe(false);
  expect(isChanged(more(draft, 2, "Top"))).toBe(true);
  expect(isChanged(change(draft, "gold", { colour: "red" }))).toBe(true);
  expect(isChanged({ ...draft, rows: draft.rows.toReversed() })).toBe(true);
});

it("names the line that is one too many, and leaves old ones alone", () => {
  const draft = draftOf([gold, { ...silver, name: "GOLD" }]);
  expect(doubles(draft)).toEqual([]);
  const two = more(draftOf([gold, silver]), 0, "silver ");
  expect(doubles(two)).toEqual([two.rows[0]!.id]);
  const both = more(more(draftOf([gold]), 1, "Top"), 2, "top");
  expect(doubles(both)).toEqual([both.rows[2]!.id]);
});

it("takes the order and the names of others, and keeps what was written", () => {
  let draft = change(draftOf([gold, silver, bronze]), "silver", { name: "Platinum" });
  draft = more(draft, 3, "New one");
  const now = [bronze, { ...silver, colour: "red" }, { ...gold, name: "Top" }];
  draft = merged(draft, now);
  expect(names(draft)).toEqual(["Bronze", "New one", "Platinum", "Top"]);
  expect(draft.rows[2]).toMatchObject({ id: "silver", colour: "red" });
  expect(draft.saw).toEqual(now);
  // Both of them gave it another name.
  const theirs = merged(draft, now.with(1, { ...silver, name: "Steel" }));
  expect(theirs.rows[2]).toMatchObject({ name: "Platinum", theirs: "Steel" });
});

it("keeps an order of one's own, with the lines of others where they put them", () => {
  const draft = draftOf([gold, silver, bronze]);
  const turned = { ...draft, rows: draft.rows.toReversed() };
  expect(names(merged(turned, [gold, option("Tin"), silver, bronze]))).toEqual([
    "Bronze",
    "Silver",
    "Gold",
    "Tin",
  ]);
});

it("makes a line whose option somebody removed a new one, if something is typed there", () => {
  const draft = change(draftOf([gold, silver]), "silver", { name: "Platinum" });
  const { rows } = merged(draft, []);
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ key: "silver", name: "Platinum", isNew: true, isGone: true });
  expect(rows[0]!.id).not.toBe("silver");
});

it("forgets to remove one that is gone already", () => {
  const draft = draftOf([gold, silver]);
  const left = { ...draft, rows: draft.rows.slice(0, 1), going: [{ ...silver, to: "gold" }] };
  expect(merged(left, [gold])).toMatchObject({ going: [], rows: [{ id: "gold" }] });
  expect(names(merged(left, [silver, gold]))).toEqual(["Gold"]);
});
