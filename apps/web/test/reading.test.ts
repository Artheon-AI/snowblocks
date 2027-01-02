import { expect, it } from "vitest";

import { wordsOf, type Source } from "@/features/records/source";
import { invalid } from "@/features/records/refused";
import { columnOf, valueFrom } from "@/sync/records/columns";
import { readValue } from "@/sync/records/reading";
import type { Field, RecordData } from "@/sync/records/types";
import examples from "../../../crates/actions/src/record/values.json";
import days from "../../../crates/actions/src/record/days.json";
import { own } from "./own-fields";

it.each(examples)("reads $typed as a $type", ({ type, typed, value, refused }) => {
  const is = own(type as Field["own_type"] & string);
  expect(readValue(is, typed)).toEqual(refused ? undefined : value);
  // What cannot be read goes as it was typed, so the server refuses it and nobody loses it.
  expect(valueFrom(is, typed)).toEqual(refused ? typed : value);
});

it("reads a day in words, from the day that it is in the workspace", () => {
  for (const { today, examples } of days)
    for (const [text, day] of Object.entries(examples))
      expect(readValue(own("date"), text, { today }), text).toBe(day ?? undefined);
});

it("keeps the currency of an amount that somebody types a number over", () => {
  const before = { once: "500", currency: "CZK", total: "500" };
  const money = own("money");
  expect(readValue(money, "18k", { before })).toEqual({ once: "18000", currency: "CZK" });
  expect(readValue(money, "18k Kč", { before })).toEqual({ once: "18000", currency: "CZK" });
  expect(readValue(money, "$18k", { before })).toBeUndefined();
  expect(invalid(money, "$18k")).toBe("This workspace has amounts in EUR.");
  expect(invalid(money, "600 a month")).toBe("Write one amount, such as 7,200.");
});

it("empties each kind of field", () => {
  for (const type of ["text", "number", "money", "date", "choice", "yes_no", "rating"] as const)
    expect(readValue(own(type), "  "), type).toBeNull();
  expect(readValue(own("rating"), "0")).toBeNull();
});

const fields = [own("yes_no"), own("several"), own("rating")];
const cell = (name: string) => columnOf({ name: "company" }, fields, name)!;
const company = {
  ...{ kind: "company", id: "1", version: 1, name: "Falk" },
  ...{ "own.yes_no": false, "own.several": ["north", "west"] },
} as RecordData;

it("has all of several choices in one cell, and saves what was added and taken away", () => {
  const several = cell("own.several");
  expect(several.read(company)).toBe("north\nwest");
  expect(several.edit(company, "north\nsouth")).toEqual([
    { field: "own.several", saw: "west", want: null },
    { field: "own.several", saw: null, want: "south" },
  ]);
  expect(several.edit(company, "")).toHaveLength(2);
  expect(several.edit(company, "west\nnorth")).toEqual([]);
  const words = wordsOf({} as Source, several.is, "north\nwest");
  expect(words).toBe("North, West");
});

it("saves yes and no as such, and says no to nobody", () => {
  const yes = cell("own.yes_no");
  expect(yes.edit(company, "true")).toEqual([{ field: "own.yes_no", saw: false, want: true }]);
  expect(yes.edit({ ...company, "own.yes_no": true } as RecordData, "false")).toEqual([
    { field: "own.yes_no", saw: true, want: false },
  ]);
  expect(wordsOf({} as Source, yes.is, "false")).toBe("No");
  expect(wordsOf({} as Source, cell("own.rating").is, "4")).toBe("4 of 5");
});
