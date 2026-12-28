import type { FieldType, Query } from "@/sync/records/types";

/** A column by the name of its cells, and how wide it is. */
export type Shown = { name: string; width: number };
/** One step of the order: by this field, and which way. */
export type Sort = NonNullable<Query["sort"]>[number];
/** So many fields a list can be sorted by. */
export const MOST_SORTS = 10;
/** How a record opens: beside the page, in a window in the centre, or as a page of its own. */
export type OpenIn = "side" | "center" | "page";
/** What somebody made of a table. What they left as it was is missing. */
export type TableLayout = {
  /** How a press on a record opens it. Beside the page until they choose something else. */
  opens?: OpenIn | undefined;
  /** The first one is the name. */
  columns?: Shown[] | undefined;
  /** By name until they choose something else, and in no special order once it is empty. */
  sort?: Sort[] | undefined;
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
  const { columns, sort, opens } = saved ?? {};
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
    ...((opens === "center" || opens === "page") && { opens }),
    ...((by.length || Array.isArray(sort)) && { sort: by }),
  };
}

/** What the two orders of a column are called. */
export function sortWords({ type }: FieldType): [up: string, down: string] {
  if (type === "number") return ["Smallest first", "Largest first"];
  if (type === "date" || type === "moment") return ["Earliest first", "Latest first"];
  if (type === "choice") return ["First to last", "Last to first"];
  return ["A to Z", "Z to A"];
}
