import type { Kind } from "@/sync/records/types";

export const companies: Kind = {
  name: "company",
  // The table is headed by what each row is, like that of the contacts.
  labels: { name: "Company" },
  beside: "location",
  joins: ["contact"],
};
