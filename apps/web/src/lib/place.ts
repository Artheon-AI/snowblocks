import { uuid } from "@snowblocks/api-client";

export type Place =
  | "home"
  | "start"
  | "help"
  | "shortcuts"
  // The CRM is in every workspace, so its pages are always there.
  | "crm-contacts"
  | "crm-companies"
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
    (typeof value === "string" &&
      ((value.startsWith("block-") && uuid.test(value.slice(6))) || !!recordIn(value)))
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
