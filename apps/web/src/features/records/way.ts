import type { At } from "@/sync/records/edits";
import { newName } from "@/sync/records/newcomers";
import type { RecordsOfPage } from "@/sync/records/records";
import { ownType } from "@/sync/records/reading";
import type { FieldType } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import { isTrashed } from "./source";

/** Whether somebody deleted a record that is still in sight, or erased it. */
export function goneFrom(records: RecordsOfPage, id: string) {
  if (records.get(id)?.trashed_at) return "trashed";
  return records.isMissing(id) ? "erased" : undefined;
}

const throughOf = (records: RecordsOfPage, at: At) =>
  records.borrows(at)?.through ?? records.column(at)?.through;
/**
 * The record that a cell needs to say something, such as the company of a job title. Empty if
 * there is none, and nothing for a cell that needs no other one.
 */
export function linkedFrom(records: RecordsOfPage, at: At) {
  const through = throughOf(records, at);
  if (!through) return undefined;
  const link = { ...at, column: through };
  const { text } = records.cell(link);
  return isTrashed(records, records.column(link)!.is, text) ? "" : text;
}
/** The same, up to date. */
export function useLinked(records: RecordsOfPage, at: At) {
  const through = throughOf(records, at);
  const id = useOf(records, at.id, () =>
    through ? records.cell({ ...at, column: through }).text : "",
  );
  // That one can come into the trash by itself.
  return useOf(records, id, () => linkedFrom(records, at));
}

/**
 * The cell with the value that this one shows: itself, or that of the record which it is about, as
 * long as there is one. A cell whose field somebody just deleted is only itself.
 */
export function shownAt(records: RecordsOfPage, at: At): At {
  const via = records.column(at)?.via;
  const borrows = records.borrows(at);
  const there = via ?? (borrows && { ...borrows, column: at.column });
  const linked = there && linkedFrom(records, at);
  return linked ? { kind: there.kind, id: linked, column: there.column } : at;
}
/** The same, up to date. */
export function useShownAt(records: RecordsOfPage, at: At): At {
  // It is drawn again with another one, and then the cell is another one too.
  useLinked(records, at);
  return shownAt(records, at);
}
/** The cell that somebody changes in this one. What a record only borrows is changed elsewhere. */
export const writtenAt = (records: RecordsOfPage, at: At) =>
  records.borrows(at) ? at : shownAt(records, at);

/** Whether somebody chooses the value from a list, and does not type it. */
export const isChosen = (is: FieldType) =>
  ["choice", "person", "link"].includes(is.type) || ownType(is) === "rating";

/**
 * How a cell can be changed: where it stands, not at all, or not here. Then it says why not, and
 * where. Until its record is read, a list has nothing to offer. A text can be typed already, and
 * the engine keeps it.
 */
export function wayOf(records: RecordsOfPage, at: At, canEdit: boolean): Way {
  const column = records.column(at);
  if (!canEdit || !column || column.made || goneFrom(records, at.id)) return "fixed";
  if (!records.get(at.id))
    return isChosen(column.is) || records.borrows(at) || column.via ? "unread" : "free";
  if (column.via) {
    const its = shownAt(records, at);
    if (its === at) return "fixed";
    // Somebody who is new has no record yet that could keep what they type.
    return newName(its.id) === undefined ? wayOf(records, its, canEdit) : "unread";
  }
  if (records.barred(at)) return "fixed";
  const linked = linkedFrom(records, at);
  if (linked === undefined) return "free";
  return records.borrows(at) ? (linked ? "elsewhere" : "free") : linked ? "free" : "elsewhere";
}
export type Way = "free" | "fixed" | "unread" | "elsewhere";
