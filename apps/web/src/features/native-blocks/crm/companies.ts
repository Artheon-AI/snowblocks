import type { Kind } from "@/sync/records/types";

export const companies: Kind = {
  name: "company",
  // The table is headed by what each row is, like that of the contacts.
  labels: { name: "Company" },
  beside: "location",
  joins: ["contact", "deal"],
  follows: ["deal"],
  workedOut: ["open_deals"],
  sum: "open_deals",
  // It is worked out, so there is nothing to say of its parts.
  aside: (column) => (column === "open_deals" ? { hint: "The sum of its open deals" } : undefined),
};
