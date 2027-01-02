import { expect, it } from "vitest";

import { pathsOf, stepIn, withPaths } from "../../src/sync/records/paths";
import type { Field } from "../../src/sync/records/types";

const about = (field: string) => ({
  ...{ field, name: field, needed: false, made: false },
  operators: [],
});
const link = (field: string, kind: string) => ({ ...about(field), type: "link", kind }) as Field;
const one = { company: { kind: "company", several: false } };

it("finds the cell that leads to the one other record", () => {
  const contact = [
    link("companies", "company"),
    { ...about("main_company"), type: "main", of: "companies" } as Field,
  ];
  expect(pathsOf(withPaths(contact, one))).toEqual([
    { name: "company", kind: "company", cell: "main_company" },
  ]);
  const deal = [link("company", "company"), link("contacts", "contact")];
  const several = { ...one, contacts: { kind: "contact", several: true } };
  // What leads to several can be no column, no order and no group.
  expect(pathsOf(withPaths(deal, several))).toEqual([
    { name: "company", kind: "company", cell: "company" },
  ]);
  expect(withPaths(deal)).toBe(deal);
});

it("takes what a link says for no step, as the server does", () => {
  const said = { ...link("company", "company"), parts: [{ field: "company.role" }] } as Field;
  const fields = withPaths([said], one);
  expect(stepIn(fields, "company.role")).toBeUndefined();
  expect(stepIn(fields, "company.own.tier")?.column).toBe("own.tier");
  expect(stepIn(fields, "company")).toBeUndefined();
});
