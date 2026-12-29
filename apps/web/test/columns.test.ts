import { expect, it } from "vitest";

import { contacts } from "../src/features/native-blocks/crm/contacts";
import { cellOf, cellsOf, columnOf, edited, isClash } from "../src/sync/records/columns";
import type { Field, RecordData } from "../src/sync/records/types";

const about = (field: string) => ({
  ...{ field, name: field, needed: false, made: false },
  operators: [],
});
const fields: Field[] = [
  { ...about("companies"), type: "link", kind: "company", most: 20 },
  { ...about("main_company"), type: "main", of: "companies" },
  { ...about("phones"), type: "phone", most: 20 },
  { ...about("main_phone"), type: "main", of: "phones" },
  { ...about("domains"), type: "domain", most: 20 },
  { ...about("employees"), type: "number", whole: true },
  { ...about("started"), type: "date" },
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
  expect(cell(cellOf.title("companies")).read(ada)).toBe("CEO");
  expect(cell(cellOf.title("companies", "lind")).edit(ada, "Adviser")).toEqual([
    {
      ...{ field: "companies", saw: { id: "lind" } },
      want: { id: "lind", job_title: "Adviser" },
    },
  ]);
  expect(cell(cellOf.title("companies")).edit(ada, "")).toEqual([
    { field: "companies", saw: { id: "berg", job_title: "CEO" }, want: { id: "berg" } },
  ]);
  // Another company in its place is another job.
  expect(after("main_company", "oat")).toMatchObject({
    companies: [{ id: "oat" }, { id: "lind" }],
    main_company: "oat",
  });
});

it("clashes only over the value that somebody changed", () => {
  const [remove] = cell(cellOf.value("phones", "+420 111")).edit(ada, "");
  const [title] = cell(cellOf.title("companies")).edit(ada, "Founder");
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
    {
      ...{ ...about("companies"), type: "link", kind: "company", most: 20 },
      parts: [
        {
          ...{ field: "companies.job_title", called: "job_title", name: "Job title" },
          ...{ type: "text", longest: 200, lines: false, operators: [] },
          ...{ add: "Add a job title", reads: "{part} at {record}" },
        },
      ],
    },
    ...fields.slice(1),
  ];
  expect(cellsOf(contacts, all)).toEqual([
    ...["name", "companies#", "main_company", "main_phone", "domains", "employees", "started"],
  ]);
  const by = ["name", "companies#", "main_phone", "phones", "domains"].map((name) => cell(name).by);
  expect(by).toEqual(["name", "companies.job_title", "main_phone", "main_phone", "domains"]);
});
