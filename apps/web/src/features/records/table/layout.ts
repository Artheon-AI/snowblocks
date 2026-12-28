import type { FieldType, Query } from "@/sync/records/types";

/** A column by the name of its cells, and how wide it is. */
export type Shown = { name: string; width: number };
/** What somebody made of a table. What they left as it was is missing. */
export type TableLayout = {
  /** The first one is the name. */
  columns?: Shown[] | undefined;
  /** By name without it. */
  sort?: Query["sort"] | undefined;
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
  const { columns, sort } = saved ?? {};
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
    ...(typeof sort?.field === "string" && {
      sort: { field: sort.field, descending: sort.descending === true },
    }),
  };
}

/** What the two orders of a column are called. */
export function sortWords({ type }: FieldType): [up: string, down: string] {
  if (type === "number") return ["Smallest first", "Largest first"];
  if (type === "date" || type === "moment") return ["Oldest first", "Newest first"];
  if (type === "choice") return ["First to last", "Last to first"];
  return ["A to Z", "Z to A"];
}
