import { parse, wayKeyFor } from "@/features/tabs/storage";
import { read, write } from "@/lib/browser-store";
import type { Place } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Query } from "@/sync/records/types";
import { periods } from "./table/typed-days";

/** The first row or card in sight, and how much of it is not. */
export type Top = { id: string; row: number; offset?: number };
/** Where they were in a table: the first row in sight, the selected cell, and what is ticked. */
export type Spot = {
  top?: Top | undefined;
  /** On a board every column has its own. */
  tops?: Record<string, Top> | undefined;
  left?: number | undefined;
  cell?: { id: string; column: string; row: number } | undefined;
  ticked?: string[] | undefined;
  /** The cell in which this search stood. */
  found?: { search: string; id: string; column: string } | undefined;
};
/** Where they were on any other page: how far each of its boxes was scrolled, and on what. */
export type Scene = {
  place: Place;
  /** The part of the record that was open. */
  part?: string | undefined;
  tops: Record<string, number>;
  /** What had the keyboard. */
  focus?: string | undefined;
};
/**
 * A list that somebody goes through. With `fixed` it is the one of before a reload, because nothing
 * on this device says what they were looking for there.
 */
export type Way = {
  query: Query;
  /** Which view of the kind it is, if the kind has any. */
  view?: string | undefined;
  fixed?: { ids: string[]; count: number } | undefined;
};
/** The way of the record on the page, and of the one beside it. */
export type Trails = {
  page?: Way | "table" | undefined;
  beside?: Way | "table" | undefined;
};

/** By the tab and the kind, or by the step of a tab. */
type Kept = {
  version: 1;
  spots: Record<string, Spot>;
  scenes: Record<string, Scene>;
  trails: Record<string, Trails>;
  tables: Record<string, Way>;
};
const nothing = (): Kept => ({
  ...{ version: 1, spots: {}, scenes: {}, trails: {}, tables: {} },
});
/** A longer list is not kept. After a reload its record stands among all of its kind. */
const MOST = 10_000;

/**
 * The way back of a browser tab, also after a reload. It is in the session storage, so it ends
 * with the browser tab, and with the access to the workspace. No name of a record stays on a
 * device, and what somebody looks for is often one, so there are only IDs in it.
 */
export function createWayBack(
  /** The key of the layout, without which nothing is kept any more. */
  layoutKey?: string,
) {
  const key = layoutKey && wayKeyFor(layoutKey);
  const saved = key && (parse(read("sessionStorage", key)) as Partial<Kept> | null);
  const kept = saved && saved.version === 1 ? { ...nothing(), ...saved } : nothing();
  /** Write it down. What belongs to a tab or a step that is gone goes. */
  function save(added = "") {
    const layout = layoutKey && read("sessionStorage", layoutKey);
    if (!key || !layout) return;
    for (const part of [kept.spots, kept.scenes, kept.trails, kept.tables])
      for (const id of Object.keys(part))
        if (id !== added && !layout.includes(id.split(" ")[0]!)) delete part[id];
    const withoutSearch = (name: string, value: unknown) => (name === "found" ? undefined : value);
    write("sessionStorage", key, JSON.stringify(kept, withoutSearch));
  }
  return {
    kept,
    save,
    /** What somebody goes through in each tab. */
    goOn(change: Pick<Kept, "trails" | "tables">) {
      Object.assign(kept, change);
      save();
    },
    /** What to note from now on about a page, and how it was when they left it, if they did. */
    scene(step: string, place: Place) {
      const known = kept.scenes[step];
      // The step can show another record since.
      const before = known?.place === place ? known : undefined;
      const now: Scene = { ...before, place, tops: { ...before?.tops } };
      kept.scenes[step] = now;
      return { before, now };
    },
    choose(step: string, part: string | undefined) {
      kept.scenes[step]!.part = part;
    },
  };
}
export type WayBack = ReturnType<typeof createWayBack>;

const id = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const day = /^\d{4}-\d\d-\d\d$/;
const saysNothing = (value: unknown) =>
  typeof value === "number" ||
  (typeof value === "string" &&
    (!value || id.test(value) || day.test(value) || periods.includes(value)));
/** What may be kept of a list. */
export function keptOf(records: RecordsOfPage, { query, view, fixed }: Way): Way | undefined {
  if (fixed) return { query, view, fixed };
  const values = [...(query.where ?? []), ...(query.any ?? [])].flatMap(({ value }) => value ?? []);
  if (!query.search && values.every(saysNothing)) return { query, view };
  const { ids, count } = records.orderOf(query).get();
  if (count === undefined || ids.length > MOST) return undefined;
  return { query: { kind: query.kind }, view, fixed: { ids, count } };
}
