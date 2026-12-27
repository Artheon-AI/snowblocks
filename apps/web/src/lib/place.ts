import { uuid } from "@snowblocks/api-client";

export type Place =
  | "home"
  | "start"
  | "help"
  | "shortcuts"
  // The CRM is in every workspace, so its pages are always there.
  | "crm-contacts"
  | `block-${string}`;
export function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    value === "crm-contacts" ||
    (typeof value === "string" && value.startsWith("block-") && uuid.test(value.slice(6)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);
