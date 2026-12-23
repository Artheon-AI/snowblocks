import { uuid } from "@snowblocks/api-client";

export type Place = "home" | "start" | "help" | "shortcuts" | `block-${string}`;
export function isPlace(value: unknown): value is Place {
  return (
    value === "home" ||
    value === "start" ||
    value === "help" ||
    value === "shortcuts" ||
    (typeof value === "string" && value.startsWith("block-") && uuid.test(value.slice(6)))
  );
}
/** A block keeps its place when its name or destination changes. */
export const blockPlace = (id: string): Place => `block-${id}`;
export const blockIn = (place: Place) => (place.startsWith("block-") ? place.slice(6) : undefined);
