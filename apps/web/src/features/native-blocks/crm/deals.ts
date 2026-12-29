import type { Kind } from "@/sync/records/types";

export const deals: Kind = {
  name: "deal",
  labels: { name: "Deal" },
  beside: "company",
  links: ["company", "contacts"],
};
