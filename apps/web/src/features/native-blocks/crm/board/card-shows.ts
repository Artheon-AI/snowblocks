import type { RecordKind } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

/**
 * What a card shows until somebody chooses. Each of these has a place of its own on it, and any
 * other field is a line with its name.
 */
export const usual = ["value", "contacts", "expected_close", "owner", "days_in_stage"];
/** The card says these anyway, or the column that it is in. */
const said = ["name", "stage", "company", "paused_until", "closed", "lost_in", "try_again_on"];
const never = new Set([
  ...said,
  ...["lost_because", "lost_note", "lost_before", "lost_before_because", "lost_before_note"],
  // Which part each contact has is not said, and neither is with what program somebody works.
  ...["contacts.role", "added_with"],
]);

/** The fields that a card can show, in the order of the fields. */
export const offeredOn = (records: RecordsOfPage, kind: RecordKind) =>
  records.cellsOf(kind).filter((name) => !never.has(name));
/** Those of them that are a line. One that this version does not know is left out. */
export const linesOf = (records: RecordsOfPage, kind: RecordKind, shown: readonly string[]) =>
  offeredOn(records, kind).filter((name) => shown.includes(name) && !usual.includes(name));
