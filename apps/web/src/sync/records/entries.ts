import type { Change, ChangedField, ChangedOption, Entry, Pointer } from "./types";

/** Whether it stands for a record, such as a note, and not for a change. */
export const isPointer = (entry: Entry): entry is Pointer => entry.entry === "pointer";
export const isChange = (entry: Entry): entry is Change => !isPointer(entry);
/** The fields of the team that a change added, changed or took away. */
export const fieldsOf = (entry: Change): ChangedField[] =>
  ("shape" in entry && entry.shape?.fields) || [];
/** What it did to options of the team. */
export const optionsOf = ({ options = [] }: Change) => options;
/** Whether an option is of a list that comes with the workspace. Only some can change those. */
export const isOurs = ({ list }: Pick<ChangedOption, "list">) => !list.includes(".own.");
/** Whether it changed what the whole team has, and not only records. */
export const isOfTeam = (entry: Change) =>
  optionsOf(entry).length > 0 || fieldsOf(entry).length > 0;

/** Records that were saved together have the ID of their change in common. */
export const keyOf = (entry: Entry) =>
  isPointer(entry)
    ? `${entry.kind} ${entry.id}`
    : `${entry.id} ${entry.entry === "change" ? entry.record_id : ""}`;
