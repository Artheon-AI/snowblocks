import { expect, it } from "vitest";

import { choicesBefore, partsOf } from "@/features/records/changes";
import { pasted } from "@/features/records/table/clipboard";
import {
  about,
  amountFrom,
  conditionsOf,
  isBlank,
  newFilter,
  starsFor,
  takesEmpty,
  whyNot,
} from "@/features/records/table/condition";
import { isCounted, sortWords } from "@/features/records/table/layout";
import { saysSo } from "@/features/records/table/look";
import { widthOf } from "@/features/native-blocks/crm/tables";
import { columnOf } from "@/sync/records/columns";
import type { Field } from "@/sync/records/types";
import { everyType, own } from "./own-fields";

const fields = everyType.map((type) => own(type));
const column = (type: (typeof everyType)[number]) =>
  columnOf({ name: "company" }, fields, `own.${type}`)!;
const asked = (type: (typeof everyType)[number]) => newFilter(column(type), own(type).operators);

it("starts each type as wide as it needs, and calls its orders by what it holds", () => {
  const of = everyType.map((type) => {
    const { is } = column(type);
    return [type, widthOf("company", `own.${type}`, is), isCounted(is), ...sortWords(is)];
  });
  expect(of).toEqual([
    ["text", 180, false, "A to Z", "Z to A"],
    ["link", 180, false, "A to Z", "Z to A"],
    ["number", 104, true, "Smallest first", "Largest first"],
    ["rating", 112, false, "Lowest first", "Highest first"],
    ["money", 116, true, "Smallest first", "Largest first"],
    ["date", 116, false, "Earliest first", "Latest first"],
    ["choice", 130, false, "First to last", "Last to first"],
    ["several", 200, false, "A to Z", "Z to A"],
    ["yes_no", 96, false, "No first", "Yes first"],
    ["person", 112, false, "A to Z", "Z to A"],
  ]);
});

it("asks a yes or no for one of both, and starts at yes", () => {
  const filter = asked("yes_no");
  const conditions = (value: boolean) =>
    conditionsOf([{ ...filter, value, orEmpty: true }], () => column("yes_no"));
  expect(isBlank(filter)).toBe(false);
  expect(conditions(true)).toEqual([{ field: "own.yes_no", is: "is", value: true }]);
  // Whoever never answered is among these without being asked for.
  expect(conditions(false)).toEqual([{ field: "own.yes_no", is: "is", value: false }]);
  expect(takesEmpty(column("yes_no"), filter)).toBe(false);
});

it("compares a rating with the stars that leave some on that side", () => {
  const filter = asked("rating");
  expect([filter.is, isBlank(filter)]).toEqual(["more_than", true]);
  expect(starsFor("more_than")).toEqual([1, 2, 3, 4]);
  expect(starsFor("less_than")).toEqual([2, 3, 4, 5]);
  expect(conditionsOf([{ ...filter, value: "3" }], () => column("rating"))).toEqual([
    { field: "own.rating", is: "more_than", value: 3 },
  ]);
  // A number of something else is no number of stars.
  const from = [column("number"), own("number").operators] as const;
  const to = [column("rating"), own("rating").operators] as const;
  const next = about({ ...asked("number"), value: "18k" }, [...from], [...to]);
  expect(isBlank(next)).toBe(true);
});

it("reads a number in a filter as in a cell", () => {
  const { is } = column("number");
  expect(["1,250.5", "18k", "many"].map((typed) => amountFrom(is, typed))).toEqual([
    ...[1250.5, 18_000, undefined],
  ]);
  expect(whyNot(is, "many")).toBe("This is not a number.");
  expect(whyNot(column("money").is, "$18k")).toBe("Values are compared in EUR.");
});

const days = { today: "2026-12-16", days: {} };
const paste = (type: (typeof everyType)[number], words: string, own = "", before?: unknown) =>
  pasted(column(type), { words, own }, [], { ...days, before });

it("pastes into each type what can be read, and says why not", () => {
  expect(paste("number", "1,250.5")).toEqual({ text: "1,250.5" });
  expect(paste("number", "many")).toEqual({ problem: "“many”: This is not a number." });
  expect(paste("money", "18k")).toEqual({ text: "18k" });
  expect(paste("money", "$18k")).toEqual({
    problem: "“$18k”: This workspace has amounts in EUR.",
  });
  const abroad = { once: "5", currency: "CZK" };
  expect(paste("money", "18k CZK", "", abroad)).toEqual({ text: "18k CZK" });
  expect(paste("date", "Friday")).toEqual({ text: "2026-12-18" });
  expect(paste("date", "soon")).toEqual({ problem: "“soon” is not a day." });
  expect(paste("yes_no", "No")).toEqual({ text: "false" });
  expect(paste("yes_no", "maybe")).toEqual({ problem: "“maybe”: Write yes or no." });
  expect(paste("rating", "4 of 5")).toEqual({ text: "4 of 5" });
  expect(paste("rating", "9")).toEqual({ problem: "“9”: Choose 1 to 5 stars." });
  expect(paste("link", "not a link")).toEqual({ text: "not a link" });
});

it("pastes several choices by their names, or all that were copied", () => {
  expect(paste("several", "West, north")).toEqual({ text: "west\nnorth" });
  expect(paste("several", "North, East")).toEqual({
    problem: "several has no option “East”.",
  });
  const copied = JSON.stringify({ type: "choice", text: "north\nsouth" });
  expect(paste("several", "North, South", copied)).toEqual({ text: "north\nsouth" });
});

it("says what was chosen and taken away among several, in one sentence each", () => {
  const change = (before: string | null, after: string | null) => ({
    ...{ field: "own.several", before, after },
  });
  const all = [change("west", null), change(null, "north"), change(null, "south")];
  const is: Field = own("several", "Markets");
  expect(partsOf({ fields: all }, [is])).toMatchObject([
    { did: "added", after: "north\nsouth", own: "added {to} to the markets{of}" },
    { did: "removed", before: "west", own: "removed {from} from the markets{of}" },
  ]);
});

it("goes back to all that was chosen before each change among several", () => {
  const change = (before: string | null, after: string | null) => ({
    ...{ field: "own.several", before, after },
  });
  const entry = (...fields: ReturnType<typeof change>[]) => ({ fields });
  const entries = [
    // It took back that west was removed.
    { undoes: "1", fields: [change("west", null)] },
    entry(change("west", null)),
    entry(change(null, "south"), change("north", null)),
    entry({ ...change("a", "b"), field: "name" }),
    entry(change(null, "west")),
    entry(change(null, "north")),
  ];
  expect(choicesBefore(entries, own("several", "Markets"), "west\nsouth")).toEqual([
    "south",
    "south\nwest",
    "north\nwest",
    "north\nwest",
    "north",
    "",
  ]);
});

it("finds the words of a cell, and nothing in a yes or no", () => {
  const says = (type: (typeof everyType)[number], text: string, name: string, look: string) =>
    saysSo(column(type).is, text, name, look, days.today);
  expect(says("yes_no", "true", "Yes", "yes")).toBe(false);
  expect(says("yes_no", "true", "Yes", "t")).toBe(false);
  expect(says("several", "north\nsouth", "North, South", "sou")).toBe(true);
});
