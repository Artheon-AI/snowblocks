import { isSeveral, ownType } from "@/sync/records/reading";
import type { FieldType, Query } from "@/sync/records/types";

/** A column by the name of its cells, and how wide it is. */
export type Shown = { name: string; width: number };
/** One step of the order: by this field, and which way. */
export type Sort = NonNullable<Query["sort"]>[number];
/** So many fields a list can be sorted by. */
export const MOST_SORTS = 10;
/** What somebody made of a table, or of the board in its place. What they left as it was is missing. */
export type TableLayout = {
  /** The first one is the name. */
  columns?: Shown[] | undefined;
  /** By name until they choose something else, and in no special order once it is empty. */
  sort?: Sort[] | undefined;
  /** Whether they want a board or a table. */
  board?: boolean | undefined;
  /**
   * The columns of the board that they folded, by the ID of their option. What has ended starts
   * folded, so there it means that they opened it.
   */
  turned?: string[] | undefined;
  /** The fields that a card of the board shows. None is a choice as well. */
  card?: string[] | undefined;
  /** Which usual fields they knew when they chose that. It grows with each one that is new. */
  cardOf?: number | undefined;
};
/** How wide a column can be. */
export const narrowest = 72;
export const widest = 640;
export const fittingWidth = (width: number) =>
  Math.max(narrowest, Math.min(widest, Math.round(width)));

/** The layouts of the tables by their kind, as far as what a device kept can be read. */
export function readLayouts(saved: unknown): Record<string, TableLayout> {
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return {};
  const all = Object.entries(saved as Record<string, TableLayout | null>);
  return Object.fromEntries(all.map(([kind, one]) => [kind, readLayout(one)]));
}
function readLayout(saved: TableLayout | null): TableLayout {
  const { columns, sort, board, turned, card, cardOf } = saved ?? {};
  const texts = (all: unknown) =>
    Array.isArray(all) ? all.filter((one): one is string => typeof one === "string") : [];
  const stages = texts(turned);
  // A device can still have the one field of before.
  const by = [sort ?? []]
    .flat()
    .filter((one: Sort | null) => typeof one?.field === "string")
    .map(({ field, descending }) => ({ field, descending: descending === true }))
    .slice(0, MOST_SORTS);
  const known = Array.isArray(columns)
    ? columns.filter(
        (one: Shown | null, at) =>
          typeof one?.name === "string" &&
          Number.isFinite(one.width) &&
          columns.findIndex((other: Shown | null) => other?.name === one.name) === at,
      )
    : [];
  return {
    ...(known.length && {
      columns: known.map(({ name, width }) => ({ name, width: fittingWidth(width) })),
    }),
    ...((by.length || Array.isArray(sort)) && { sort: by }),
    ...(typeof board === "boolean" && { board }),
    ...(stages.length && { turned: stages }),
    ...(Array.isArray(card) && {
      card: texts(card),
      ...(typeof cardOf === "number" && { cardOf }),
    }),
  };
}

/** Whether it is an amount or a number, which stands at the right. */
export const isCounted = (is: FieldType) =>
  ["number", "money", "days"].includes(is.type) && ownType(is) !== "rating";
/** What the two orders of a column are called. */
export function sortWords(is: FieldType): [up: string, down: string] {
  const { type } = is;
  if (ownType(is) === "rating") return ["Lowest first", "Highest first"];
  if (type === "yes_no") return ["No first", "Yes first"];
  if (isCounted(is)) return ["Smallest first", "Largest first"];
  if (type === "date" || type === "moment") return ["Earliest first", "Latest first"];
  if (type === "choice" && !isSeveral(is)) return ["First to last", "Last to first"];
  // Something to do stands by its day.
  if (type === "link" && is.kind === "task") return ["Due soonest first", "Due latest first"];
  return ["A to Z", "Z to A"];
}
