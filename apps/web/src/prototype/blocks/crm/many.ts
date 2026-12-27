// PROTOTYPE ONLY. What a contact can have several of: email addresses, phone numbers and companies.
// The main one stands in the field every table shows. Only where there are more does a list of all of
// them stand beside it, with the main one first.
import type { Rec, Ref, Value } from "./model";

/** The list, and the field of its first. */
export const MANY: Record<string, string> = {
  emails: "email",
  phones: "phone",
  companies: "company",
};
/** "emails" for "email", or nothing for a field that has one value. */
export const manyOf = (field: string): string | undefined =>
  Object.keys(MANY).find((many) => MANY[many] === field);

export const listOf = (value: Value): string[] =>
  Array.isArray(value) ? value.filter(Boolean) : typeof value === "string" && value ? [value] : [];

/** All of them, the main one first. */
export const inOrder = (values: Record<string, Value>, many: string): string[] => [
  ...new Set([...listOf(values[MANY[many] ?? ""]), ...listOf(values[many])]),
];
export const emailsOf = (rec: Pick<Rec, "values">): string[] => inOrder(rec.values, "emails");
export const phonesOf = (rec: Pick<Rec, "values">): string[] => inOrder(rec.values, "phones");
export const companiesOf = (rec: Pick<Rec, "values">): Ref[] => inOrder(rec.values, "companies");

/** What somebody does at a company, which can be another one than their main one. */
export const titleAt = (rec: Rec, company: Ref): string =>
  String((rec.values.company === company ? rec.values.title : rec.titles?.[company]) ?? "");
