import { expect, test } from "vitest";

import { earlierIn, namedIn, partsOf } from "../src/features/records/changes";
import type { Change, Field } from "../src/sync/records/types";

const about = { needed: false, made: false, operators: [] };
const fields: Field[] = [
  { field: "body", name: "Body", ...about, type: "text", longest: 50_000, lines: true },
  {
    ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact"], most: 50 },
  },
];
const change = (...all: [field: string, before: unknown, after: unknown][]) =>
  ({
    ...{ entry: "change", kind: "letter", record_id: "one", what: "edited" },
    fields: all.map(([field, before, after]) => ({ field, before, after })),
  }) as unknown as Extract<Change, { entry: "change" }>;
const short = (excerpt: string) => ({ partial: true, excerpt });

test("a changed long text is said by its first words, and never comes back as them", () => {
  const long = `${"Snow in the morning. ".repeat(7)}`;
  const entry = change(["body", short(long), short("Thaw.")]);
  const [part, ...others] = partsOf(entry, fields);
  expect(others).toEqual([]);
  expect(part).toMatchObject({ did: "changed", what: "body", after: "Thaw.", isInPart: true });
  expect(part!.before).toBe(
    "Snow in the morning. Snow in the morning. Snow in the morning. Snow in the morni…",
  );
  // The menu of a field offers what was there before, and only a whole value can be put back.
  expect(earlierIn(entry, fields, ["body"])).toEqual([]);
  // It names no other record.
  expect(namedIn(entry)).toEqual(["one"]);
  expect(partsOf(change(["body", null, short("Thaw.")]), fields)[0]).toMatchObject({ did: "set" });
});

test("a link to several kinds is called by the kind that it leads to", () => {
  const [berg, ada, holm] = [
    { kind: "company", id: "berg" },
    { kind: "contact", id: "ada" },
    { kind: "company", id: "holm" },
  ];
  const said = (...all: Parameters<typeof change>) =>
    partsOf(change(...all), fields).map(({ did, what }) => `${did} ${what}`);
  expect(said(["about", null, berg], ["about", null, ada])).toEqual([
    "added company",
    "added contact",
  ]);
  expect(said(["about", ada, null])).toEqual(["removed contact"]);
  expect(said(["about", berg, null], ["about", null, holm])).toEqual(["changed company"]);
  // Another kind in the place of one is another record.
  expect(said(["about", berg, null], ["about", null, ada])).toEqual(["changed record"]);
});
