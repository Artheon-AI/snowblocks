import { uuid } from "@snowblocks/api-client";

/** The page with all records of a kind, for every kind. */
export const recordPages = { company: "crm-companies", contact: "crm-contacts" } as const;
/** The kinds of records that have a page. */
export type RecordKind = keyof typeof recordPages;
export type RecordsPlace = (typeof recordPages)[RecordKind];
const pages = Object.entries(recordPages) as [RecordKind, RecordsPlace][];

export type Place =
  | "home"
  | "start"
  | "help"
  | "shortcuts"
  // The CRM is in every workspace, so its pages are always there.
  | RecordsPlace
  | "crm-changes"
  | `crm-changes-${string}`
  | `block-${string}`
  | `record-${RecordKind}-${string}`;
export function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    value === "crm-changes" ||
    pages.some(([, page]) => page === value) ||
    (typeof value === "string" &&
      ((value.startsWith("block-") && uuid.test(value.slice(6))) ||
        !!recordIn(value) ||
        !!changesIn(value)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);
/** A record keeps its place too, whatever it is called. */
export const recordPlace = (kind: RecordKind, id: string): Place => `record-${kind}-${id}`;
const record = new RegExp(`^record-(${Object.keys(recordPages).join("|")})-(.*)$`, "s");
export function recordIn(place: string): { kind: RecordKind; id: string } | undefined {
  const [, kind, id = ""] = record.exec(place) ?? [];
  return kind && uuid.test(id) ? { kind: kind as RecordKind, id } : undefined;
}
/** Only the pages that show records can have one over them. */
export const isUnderRecords = (place: Place) => /^(crm|record)-/.test(place);
/** The name under which a device keeps how a page shows its records. */
export const viewOf = (place: Place) =>
  recordIn(place)?.kind ?? pages.find(([, page]) => page === place)?.[0] ?? "changes";
/** The record that is open beside a page, as far as what an address or a device says can be read. */
export const readPeek = (over: Place, place: unknown): Place | undefined =>
  isUnderRecords(over) && isPlace(place) && recordIn(place) ? place : undefined;
/** One change or one run of the CRM. Without an ID it is everything that changed there. */
export const changesPlace = (id: string): Place => (id ? `crm-changes-${id}` : "crm-changes");
export function changesIn(place: string) {
  const [, id = ""] = /^crm-changes-(.*)$/s.exec(place) ?? [];
  return uuid.test(id) ? id : undefined;
}
