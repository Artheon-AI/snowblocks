import type { Change, ChangedField, Entry, Pointer } from "./types";

/** Whether it stands for a record, such as a note, and not for a change. */
export const isPointer = (entry: Entry): entry is Pointer => entry.entry === "pointer";
export const isChange = (entry: Entry): entry is Change => !isPointer(entry);
/** The fields of the team that a change added, changed or took away. */
export const fieldsOf = (entry: Change): ChangedField[] =>
  ("shape" in entry && entry.shape?.fields) || [];

/** Records that were saved together have the ID of their change in common. */
export const keyOf = (entry: Entry) =>
  isPointer(entry)
    ? `${entry.kind} ${entry.id}`
    : `${entry.id} ${entry.entry === "change" ? entry.record_id : ""}`;
