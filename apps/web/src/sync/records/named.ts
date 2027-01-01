import type { Together } from "./together";
import type { Adds, Writing } from "./written";

const idOf = (one: unknown) => (typeof one === "string" ? one : (one as { id: string }).id);
/** The IDs in one of the things that a new record says beside its texts. */
export const namedIn = (value: unknown) => (Array.isArray(value) ? value.map(idOf) : []);
/** The same without those. */
export const withoutGone = (adds: Adds, isGone: (id: string) => boolean): Adds =>
  Object.fromEntries(
    Object.entries(adds).map(([field, value]) => [
      field,
      Array.isArray(value) ? value.filter((one) => !isGone(idOf(one))) : value,
    ]),
  );
/** The records that a new one is about or names. */
export const idsIn = ({ adds, own }: Writing, rules: Record<string, Together>) => [
  ...Object.values(adds ?? {}).flatMap(namedIn),
  ...Object.entries(rules).flatMap(([field, { names }]) => names?.(own[field]?.mine ?? "") ?? []),
];
export const without = <T>(all: Record<string, T>, isOut: (key: string) => boolean) =>
  Object.fromEntries(Object.entries(all).filter(([key]) => !isOut(key)));
