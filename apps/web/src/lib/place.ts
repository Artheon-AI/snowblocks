import { uuid } from "@snowblocks/api-client";

export type Place =
  | "home"
  | "start"
  | "help"
  | "shortcuts"
  // The CRM is in every workspace, so its pages are always there.
  | "crm-contacts"
  | "crm-companies"
  | "crm-changes"
  | `crm-changes-${string}`
  | `block-${string}`
  | `record-${RecordKind}-${string}`;
/** The kinds of records that have a page. */
export type RecordKind = "contact" | "company";
export function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    value === "crm-contacts" ||
    value === "crm-companies" ||
    value === "crm-changes" ||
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
export function recordIn(place: string): { kind: RecordKind; id: string } | undefined {
  const [, kind, id = ""] = /^record-(contact|company)-(.*)$/s.exec(place) ?? [];
  return kind && uuid.test(id) ? { kind: kind as RecordKind, id } : undefined;
}
/** A record that is open over a page: beside it, or in a window in the centre. */
export type Peek = { place: Place; as: "side" | "center" };
/** Only the pages that show records can have one over them. */
export const isUnderRecords = (place: Place) => /^(crm|record)-/.test(place);
/** The name under which a device keeps how a page shows its records. */
export const viewOf = (place: Place) =>
  recordIn(place)?.kind ??
  ({ "crm-contacts": "contact", "crm-companies": "company" } as Record<string, RecordKind>)[
    place
  ] ??
  "changes";
/** What an address or a device says about it, as far as it can be read. */
export function readPeek(over: Place, place: unknown, as: unknown): Peek | undefined {
  if (!isUnderRecords(over) || !isPlace(place) || !recordIn(place)) return undefined;
  return { place, as: as === "center" ? "center" : "side" };
}
export const isSamePeek = (one: Peek | undefined, other: Peek | undefined) =>
  one?.place === other?.place && one?.as === other?.as;
/** One change or one run of the CRM. Without an ID it is everything that changed there. */
export const changesPlace = (id: string): Place => (id ? `crm-changes-${id}` : "crm-changes");
export function changesIn(place: string) {
  const [, id = ""] = /^crm-changes-(.*)$/s.exec(place) ?? [];
  return uuid.test(id) ? id : undefined;
}
