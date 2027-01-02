import { expect, it } from "vitest";

import { contacts } from "../src/features/native-blocks/crm/contacts";
import { cellOf, cellsOf, columnOf, edited, isClash } from "../src/sync/records/columns";
import { asSent, knownFrom, newText, settled } from "../src/sync/records/newcomers";
import type { Field, FieldPart, Kind, RecordData } from "../src/sync/records/types";
import { jobTitle } from "./records/job-title";

const about = (field: string) => ({
  ...{ field, name: field, needed: false, made: false },
  operators: [],
});
const fields: Field[] = [
  { ...about("companies"), type: "link", kind: "company", most: 20, parts: [jobTitle] },
  { ...about("main_company"), type: "main", of: "companies" },
  { ...about("phones"), type: "phone", most: 20 },
  { ...about("main_phone"), type: "main", of: "phones" },
  { ...about("domains"), type: "domain", most: 20 },
  { ...about("employees"), type: "number", whole: true },
  { ...about("started"), type: "date" },
  { ...about("value"), type: "money", currencies: ["EUR", "USD"] },
];
const ada = {
  ...{ kind: "contact", id: "ada", version: 1, name: "Ada" },
  ...{ phones: ["+420 111", "+420 222", "+420 333"], main_phone: "+420 222" },
  ...{ companies: [{ id: "berg", job_title: "CEO" }, { id: "lind" }], main_company: "berg" },
  ...{ domains: ["ada.example", "ada.test"], employees: 12 },
} as RecordData;
const cell = (name: string) => columnOf(contacts, fields, name)!;
/** The fields of the record once somebody wrote this in the cell. */
const after = (name: string, want: string) =>
  edited(fields, ada, cell(name).edit(ada, want)) as Record<string, unknown>;

it("saves a number that is clear, and sends one that is not as it was typed", () => {
  const want = (text: string) => cell("employees").edit(ada, text)[0]?.want;
  expect(["1500", "12,000", "12 000", " -3 ", "2.5"].map(want)).toEqual([
    ...[1500, 12_000, 12_000, -3, 2.5],
  ]);
  expect(["1,5", "many", "1,00"].map(want)).toEqual(["1,5", "many", "1,00"]);
  expect(cell("employees").edit(ada, "")).toEqual([{ field: "employees", saw: 12, want: null }]);
  expect(cell("employees").edit(ada, "12")).toEqual([]);
  expect(cell("started").edit(ada, "")).toEqual([]);
});

it("saves a value in money as exact texts, and opens it as somebody can type it", () => {
  const year = { monthly: "833.333333", months: 12, currency: "EUR" };
  const deal = { ...ada, value: { ...year, total: "10000" } } as RecordData;
  const value = cell("value");
  expect(value.read(deal)).toBe("€833.333333/month for 12 months");
  // Leaving it as it is changes nothing, whatever the server worked out.
  expect(value.edit(deal, value.read(deal))).toEqual([]);
  expect(value.edit(deal, "10,000 a year")).toEqual([]);
  const want = (text: string) => value.edit(ada, text)[0]?.want;
  expect(want("10,000 a year")).toEqual(year);
  expect(want("$18k")).toEqual({ once: "18000", currency: "USD" });
  // A plain number keeps the currency that the deal has, and only one that somebody types is another.
  const abroad = {
    ...ada,
    value: { once: "18000", currency: "USD", total: "18000" },
  } as RecordData;
  const next = (text: string) => value.edit(abroad, text)[0]?.want;
  expect(next("12000")).toEqual({ once: "12000", currency: "USD" });
  expect(next("600 a month")).toEqual({ monthly: "600", months: 12, currency: "USD" });
  expect(next("€12000")).toEqual({ once: "12000", currency: "EUR" });
  expect(value.edit(abroad, "18,000")).toEqual([]);
  // One that is not understood goes as it is, and the server refuses it.
  expect(want("0,125")).toBe("0,125");
  expect(want("")).toBeUndefined();
});

it("changes the main one of several where it stands, and it stays the main one", () => {
  expect(cell("main_phone").read(ada)).toBe("+420 222");
  expect(cell("main_phone").edit(ada, "+420 999")).toEqual([
    { field: "phones", saw: "+420 222", want: null },
    { field: "phones", saw: null, want: "+420 999" },
    { field: "main_phone", saw: "+420 222", want: "+420 999" },
  ]);
  expect(after("main_phone", "+420 999")).toMatchObject({
    phones: ["+420 111", "+420 999", "+420 333"],
    main_phone: "+420 999",
  });
  // Without it the first of the others is the main one.
  expect(after("main_phone", "")).toMatchObject({
    phones: ["+420 111", "+420 333"],
    main_phone: "+420 111",
  });
  // One that is there already is not there twice.
  expect(after("main_phone", "00420 333")).toMatchObject({
    phones: ["+420 111", "00420 333"],
    main_phone: "00420 333",
  });
});

it("changes, adds and removes one of the others by itself", () => {
  const second = cellOf.value("phones", "+420 111");
  expect(cell(second).edit(ada, "+420 444")).toEqual([
    { field: "phones", saw: "+420 111", want: null },
    { field: "phones", saw: null, want: "+420 444" },
  ]);
  expect(cell(second).edit(ada, "")).toEqual([{ field: "phones", saw: "+420 111", want: null }]);
  // Another spelling is the same number.
  expect(cell(second).edit(ada, "+420 1 11")).toEqual([
    { field: "phones", saw: "+420 111", want: "+420 1 11" },
  ]);
  const added = cellOf.added("phones");
  expect(cell(added).read(ada)).toBe("");
  expect(after(added, "+420 555")).toMatchObject({
    phones: ["+420 111", "+420 222", "+420 333", "+420 555"],
    main_phone: "+420 222",
  });
  expect(after(cellOf.chosen("main_phone"), "+420 333")).toMatchObject({
    phones: ada["phones" as "name"],
    main_phone: "+420 333",
  });
  // Without a main one the first leads.
  expect(cell("domains").read(ada)).toBe("ada.example");
  expect(cell("domains").edit(ada, "https://www.ada.example/")).toEqual([
    { field: "domains", saw: "ada.example", want: "https://www.ada.example/" },
  ]);
});

it("keeps the job title with its company", () => {
  expect(cell(cellOf.part("companies.job_title")).read(ada)).toBe("CEO");
  expect(cell(cellOf.part("companies.job_title", "lind")).edit(ada, "Adviser")).toEqual([
    {
      ...{ field: "companies", saw: { id: "lind" } },
      want: { id: "lind", job_title: "Adviser" },
    },
  ]);
  expect(cell(cellOf.part("companies.job_title")).edit(ada, "")).toEqual([
    { field: "companies", saw: { id: "berg", job_title: "CEO" }, want: { id: "berg" } },
  ]);
  // Another company in its place is another job.
  expect(after("main_company", "oat")).toMatchObject({
    companies: [{ id: "oat" }, { id: "lind" }],
    main_company: "oat",
  });
});

it("names a company that nobody has yet, and has its ID once it is saved", () => {
  const berg = newText("New # Berg");
  const edits = cell("main_company").edit(ada, berg);
  expect(edits.map(asSent).map(({ field, want }) => [field, want])).toEqual([
    ["companies", null],
    ["companies", { new: "New # Berg" }],
    ["main_company", { new: "New # Berg" }],
  ]);
  const now = edited(fields, ada, edits);
  expect(cell("main_company").read(now)).toBe(berg);
  // Everything about it can wait for the answer: what somebody saw, their text and the cell.
  const title = cellOf.part("companies.job_title", berg);
  const [edit] = cell(title).edit(now, "Adviser");
  expect(edit).toMatchObject({ saw: { new: "New # Berg" }, want: { job_title: "Adviser" } });
  const known = knownFrom(edits, [
    { field: "companies", before: { id: "lind" }, after: null },
    { field: "companies", before: null, after: { id: "berg" } },
  ]);
  expect(settled({ edit, title, now }, known)).toMatchObject({
    edit: { saw: { id: "berg" }, want: { id: "berg", job_title: "Adviser" } },
    title: cellOf.part("companies.job_title", "berg"),
    now: { main_company: "berg" },
  });
});

it("names an option that the team does not have, and has its ID once it is saved", () => {
  const choice = { type: "choice", options: [] } as const;
  const own = [
    { ...about("own.tier"), ...choice, own_type: "choice" },
    { ...about("own.markets"), ...choice, own_type: "several", most: 20 },
    {
      ...{ ...about("contacts"), type: "link", kind: "contact", most: 20 },
      parts: [{ ...about("contacts.role"), ...choice, called: "role", add: "", reads: "" }],
    },
  ] as unknown as Field[];
  const deal = {
    ...{ kind: "deal", id: "pilot", version: 1, name: "Pilot" },
    ...{ "own.markets": ["north"], contacts: [{ id: "ada", place: 1 }] },
  } as unknown as RecordData;
  const edit = (name: string, want: string) =>
    columnOf({ name: "deal" } as Kind, own, name)!.edit(deal, want);
  const silver = newText("Silver");
  const tier = edit("own.tier", silver);
  expect(tier.map(asSent)).toEqual([{ field: "own.tier", saw: null, want: { new: "Silver" } }]);
  const replaced = (field: string, after: unknown, before: unknown = null) => [
    { field, before, after },
  ];
  expect(settled(silver, knownFrom(tier, replaced("own.tier", "s")))).toBe("s");

  // It stands in the middle of what somebody goes on with.
  const markets = edit("own.markets", `north\n${silver}`);
  expect(markets).toMatchObject([{ saw: null, want: { new: "Silver" } }]);
  for (const now of [
    replaced("own.markets", "s"),
    replaced("own.markets", ["north", "s"], ["north"]),
  ])
    expect(settled(`north\n${silver}\nwest`, knownFrom(markets, now))).toBe("north\ns\nwest");

  const role = edit(cellOf.part("contacts.role", "ada"), silver);
  expect(role).toMatchObject([{ want: { id: "ada", role: { new: "Silver" } } }]);
  const said = replaced("contacts", { id: "ada", place: 1, role: "s" }, { id: "ada", place: 1 });
  expect(settled(silver, knownFrom(role, said))).toBe("s");
});

it("clashes only over the value that somebody changed", () => {
  const [remove] = cell(cellOf.value("phones", "+420 111")).edit(ada, "");
  const [title] = cell(cellOf.part("companies.job_title")).edit(ada, "Founder");
  const now = (change: object) => ({ ...ada, ...change }) as RecordData;
  expect(isClash(fields, now({ phones: ["+420 111"] }), remove!)).toBe(false);
  expect(isClash(fields, now({ phones: ["+420 1-11"] }), remove!)).toBe(true);
  // Somebody else removed it too.
  expect(isClash(fields, now({ phones: [] }), remove!)).toBe(false);
  const works = (job_title: string) => now({ companies: [{ id: "berg", job_title }] });
  expect(isClash(fields, works("Chair"), title!)).toBe(true);
  expect(isClash(fields, works("Founder"), title!)).toBe(false);
  expect(isClash(fields, now({ companies: [] }), title!)).toBe(true);
});

it("offers each field once as a column, and its main value of several", () => {
  const all: Field[] = [
    { ...about("first_name"), type: "text", longest: 200, lines: false },
    ...fields,
  ];
  expect(cellsOf(contacts, all)).toEqual([
    ...[
      "name",
      "companies.job_title",
      "main_company",
      "main_phone",
      "domains",
      "employees",
      "started",
      "value",
    ],
  ]);
  const by = ["name", "companies.job_title", "main_phone", "phones", "domains"].map(
    (name) => cell(name).by,
  );
  expect(by).toEqual(["name", "companies.job_title", "main_phone", "main_phone", "domains"]);
});

const part = (field: string, more: object) =>
  ({
    ...{ ...about(field), called: field.split(".")[1], type: "choice", options: [] },
    ...{ add: "Add it", reads: "{part} on {record}", ...more },
  }) as unknown as FieldPart;
/** A kind that nobody has yet: one company that says something, and people in an order. */
const deals: Kind = { name: "deal" };
const ofDeal: Field[] = [
  { ...about("company"), type: "link", kind: "company", parts: [part("company.as", {})] },
  {
    ...{ ...about("contacts"), type: "link", kind: "contact", most: 20, ordered: true },
    parts: [part("contacts.role", {}), part("contacts.share", { type: "number", whole: true })],
  },
];
const deal = {
  ...{ kind: "deal", id: "one", version: 1, name: "One" },
  company: { id: "berg", as: "partner" },
  contacts: [
    { id: "ada", place: 1, role: "buyer", share: 60 },
    { id: "bea", place: 2 },
  ],
} as RecordData;
const inDeal = (name: string) => columnOf(deals, ofDeal, name)!;
const dealAfter = (name: string, want: string) =>
  edited(ofDeal, deal, inDeal(name).edit(deal, want)) as Record<string, unknown>;

it("reads and changes every part of a link of any kind, also where there is only one", () => {
  expect(cellsOf(deals, ofDeal)).toEqual([
    ...["company", "company.as", "contacts", "contacts.role", "contacts.share"],
  ]);
  expect(inDeal("company.as")).toMatchObject({ through: "company", needs: "company" });
  expect(inDeal("company.as").read(deal)).toBe("partner");
  expect(dealAfter("company.as", "")).toMatchObject({ company: { id: "berg" } });
  // Without a main one it is about the first.
  expect(inDeal("contacts.role")).toMatchObject({ through: "contacts", needs: "contact" });
  expect(inDeal("contacts.role").read(deal)).toBe("buyer");
  expect(inDeal(cellOf.part("contacts.role", "bea")).read(deal)).toBe("");
  // What else it says stays.
  expect(inDeal("contacts.share").edit(deal, "40")).toEqual([
    {
      ...{ field: "contacts", saw: { id: "ada", place: 1, role: "buyer", share: 60 } },
      want: { id: "ada", place: 1, role: "buyer", share: 40 },
    },
  ]);
  // Another company says nothing yet.
  expect(dealAfter("company", "lind")).toMatchObject({ company: { id: "lind" } });
  const [clash] = inDeal("contacts.share").edit(deal, "40");
  const now = (link: object) => ({ ...deal, contacts: [link] }) as RecordData;
  expect(isClash(ofDeal, now({ id: "ada", place: 1, role: "user", share: 60 }), clash!)).toBe(true);
});

it("keeps the order of links, and puts a new one behind the others", () => {
  const ids = (record: Record<string, unknown>) =>
    (record["contacts"] as { id: string }[]).map(({ id }) => id);
  expect(ids(dealAfter(cellOf.added("contacts"), "cy"))).toEqual(["ada", "bea", "cy"]);
  // Another one stands where the first one stood.
  expect(ids(dealAfter("contacts", "cy"))).toEqual(["cy", "bea"]);
  const [move] = [
    { field: "contacts", saw: { id: "bea", place: 2 }, want: { id: "bea", place: 0 } },
  ];
  expect(ids(edited(ofDeal, deal, [move]) as Record<string, unknown>)).toEqual(["bea", "ada"]);
  // Somebody comes back with everything that the link said.
  const back = cellOf.added("contacts", { role: "buyer", share: 5 });
  expect(inDeal(back).edit(deal, "cy")).toEqual([
    { field: "contacts", saw: null, want: { id: "cy", role: "buyer", share: 5 } },
  ]);
});
