import { expect, test } from "vitest";

import { calledAmong, type Person } from "../src/components/person";

const people = (...all: [string, string][]) =>
  new Map(all.map(([username, name]) => [username, { username, name } satisfies Person]));

test("a name stands alone until another person has the same one", () => {
  const nora = { username: "nora", name: "Nora Berg" };
  const says = (...all: [string, string][]) => {
    const known = people(["nora", "Nora Berg"], ...all);
    return [calledAmong(known, nora), calledAmong(known, nora, true)];
  };
  expect(says()).toEqual(["Nora Berg", "Nora"]);
  expect(says(["mia", "Mia Berg"])).toEqual(["Nora Berg", "Nora"]);
  expect(says(["lind", "nora Lind"])).toEqual(["Nora Berg", "Nora Berg"]);
  // They look the same, whatever is between the letters.
  for (const same of ["nora berg", "Nora\u00a0 Berg", "Nora\u200b Berg"])
    expect(says(["nberg", same])).toEqual(["Nora Berg (nora)", "Nora Berg (nora)"]);
});

test("an answer from before a new name says the new one", () => {
  const known = people(["nora", "Nora Holm"], ["nberg", "Nora Berg"]);
  expect(calledAmong(known, { username: "nora", name: "Nora Berg" })).toBe("Nora Holm");
});

test("a name that is the username says nothing twice", () => {
  const known = people(["nora", "Nora"], ["nberg", "Nora"]);
  expect([...known.values()].map((one) => calledAmong(known, one))).toEqual([
    "Nora",
    "Nora (nberg)",
  ]);
});
