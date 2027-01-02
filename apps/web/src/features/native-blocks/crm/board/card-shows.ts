import type { TableLayout } from "@/features/records/table/layout";
import type { RecordKind } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";

/**
 * What a card shows until somebody chooses. Each of these has a place of its own on it, and any
 * other field is a line with its name.
 */
export const usual = ["value", "next_step", "contacts", "expected_close", "owner", "days_in_stage"];
/** What a choice of today knows. A usual field that is new gets the next number. */
const NOW = 1;
const since: Record<string, number> = { next_step: 1 };
/**
 * What somebody chose, with the usual fields that are new since then. Whoever takes one of these off
 * again chose that with it, so it stays off.
 */
export const chosenOf = ({ card, cardOf = 0 }: Pick<TableLayout, "card" | "cardOf">) =>
  card && [...card, ...usual.filter((name) => (since[name] ?? 0) > cardOf && !card.includes(name))];
/** The change of a layout to these. Without any the cards show the usual ones. */
export const choosing = (card: string[] | undefined): TableLayout => ({
  card,
  cardOf: card && NOW,
});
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
  records
    .cellsOf(kind)
    .filter((name) => !never.has(name) && !records.column({ kind, column: name })!.via);
/** Those of them that are a line. One that this version does not know is left out. */
export const linesOf = (records: RecordsOfPage, kind: RecordKind, shown: readonly string[]) =>
  offeredOn(records, kind).filter((name) => shown.includes(name) && !usual.includes(name));
