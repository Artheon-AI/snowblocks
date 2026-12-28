import type { LineCells } from "@/features/records/table/lines";
import type { Shown } from "@/features/records/table/layout";
import type { RecordKind } from "@/lib/place";
import { cellOf } from "@/sync/records/columns";

/** The columns that a table starts with, in their order. */
export const startColumns: Record<RecordKind, Shown[]> = {
  contact: [
    { name: "name", width: 240 },
    { name: cellOf.title("companies"), width: 180 },
    { name: "main_company", width: 180 },
    { name: "status", width: 140 },
    { name: "main_email", width: 240 },
    { name: "main_phone", width: 160 },
    { name: "owner", width: 160 },
    { name: "added_by", width: 160 },
  ],
  company: [
    { name: "name", width: 240 },
    { name: "status", width: 140 },
    { name: "owner", width: 160 },
    { name: "website", width: 220 },
    { name: "location", width: 180 },
    { name: "added_by", width: 160 },
    { name: "created_at", width: 140 },
  ],
};

/** What a line on a phone says beside the name. */
export const lineCells: Record<RecordKind, LineCells> = {
  contact: {
    beside: "status",
    below: [cellOf.title("companies"), "main_company"],
    instead: "main_email",
  },
  company: { beside: "status", below: ["website", "location"] },
};
