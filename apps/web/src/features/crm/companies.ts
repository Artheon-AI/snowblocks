import type { Kind } from "@/sync/records/types";

export const companies: Kind = { name: "company", joins: ["contact"] };
