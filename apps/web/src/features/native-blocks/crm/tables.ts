import type { Shown, Sort } from "@/features/records/table/layout";
import type { RecordKind } from "@/lib/place";
import { cellOf } from "@/sync/records/columns";
import type { RecordsOfPage } from "@/sync/records/records";
import { ownType } from "@/sync/records/reading";
import type { Field, FieldType } from "@/sync/records/types";
import type { View } from "./deal-views";

const title = cellOf.part("companies.job_title");
/** How wide a column is until somebody changes it. */
const widths: Record<RecordKind, Record<string, number>> = {
  contact: {
    ...{ name: 220, [title]: 190, main_company: 190, main_email: 220, main_phone: 140 },
    ...{ owner: 112, status: 140, location: 150, linkedin: 200 },
  },
  company: {
    ...{ name: 240, status: 140, owner: 112, website: 180, location: 160, industry: 130 },
    ...{ employees: 104, phone: 140, linkedin: 180, description: 240 },
  },
  deal: {
    ...{ name: 260, stage: 130, value: 112, expected_close: 124, owner: 112, company: 190 },
    ...{ contacts: 200, type: 128, days_in_stage: 112, expected_value: 124, paused_until: 120 },
    ...{ lost_because: 150, lost_note: 220, lost_in: 128, try_again_on: 120, closed: 112 },
    ...{ runs_until: 112, next_step: 240 },
  },
};
const common: Record<string, number> = {
  added_by: 140,
  created_at: 112,
  source: 112,
  open_deals: 116,
};
/** The same for a field that the team added, by its type. */
const ofTeam: Record<NonNullable<Field["own_type"]>, number> = {
  ...{ text: 180, number: 104, money: 116, date: 116, choice: 130, several: 200 },
  ...{ yes_no: 96, link: 180, person: 112, rating: 112 },
};
const widthOfTeam = (type: Field["own_type"]) => (type ? ofTeam[type] : undefined);
export const widthOf = (kind: RecordKind, name: string, is?: FieldType) =>
  widths[kind]?.[name] ?? common[name] ?? widthOfTeam(is && ownType(is)) ?? 160;

/** The same for a cell of the table. What the company says is as wide as in the table of companies. */
export function widthIn(records: RecordsOfPage, kind: RecordKind, name: string) {
  const { is, via } = records.column({ kind, column: name }) ?? {};
  return via ? widthOf(via.kind as RecordKind, via.column, is) : widthOf(kind, name, is);
}

const start: Partial<Record<RecordKind, string[]>> = {
  contact: [
    ...["name", title, "main_company", "status", "main_email", "main_phone"],
    ...["owner", "added_by"],
  ],
  company: [
    ...["name", "status", "owner", "open_deals", "website", "location", "added_by"],
    "created_at",
  ],
};
/** What a table that somebody arranged earlier calls a column that has another name now. */
export const nameNow = (name: string) => (name === "companies#" ? title : name);
/** The columns that a table starts with, in their order. Each tab of a page has its own. */
export const startColumns = (kind: RecordKind, view?: View): Shown[] =>
  (view?.columns ?? start[kind] ?? ["name"]).map((name) => ({ name, width: widthOf(kind, name) }));
/** How a table is sorted until somebody chooses something else. The instance does it by itself. */
export const byName: Sort = { field: "name", descending: false };
