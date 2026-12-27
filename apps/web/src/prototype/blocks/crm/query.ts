// PROTOTYPE ONLY. Which records a view shows and in which order: its filters, its sorting and
// what was typed in the page's search.
import { daysTo } from "./dates";
import { valueOf, type Row } from "./derive";
import { compareValues, textOf } from "./values";
import {
  blank,
  recordIn,
  recordsOf,
  type Data,
  type Filter,
  type Op,
  type PageId,
  type Rec,
  type Sort,
  type Value,
  type View,
  kindOnPage,
} from "./model";
import { fieldAt, isMoney, total } from "./schema";

/** Everything a page can show, before any filter. */
export function rowsOn(data: Data, page: PageId): Row[] {
  const list = page.startsWith("list-") ? data.lists[page.slice(5)] : undefined;
  if (list)
    return list.entries.flatMap((entry) => {
      const rec = recordIn(data, entry.ref);
      return rec && !rec.deleted ? [{ key: entry.id, rec, entry, list }] : [];
    });
  return recordsOf(data, kindOnPage(page, data)).map((rec) => ({ key: rec.ref, rec }));
}

const number = (value: Value) => (isMoney(value) ? total(value) : Number(value));
const TEST: Record<Op, (value: Value, wanted: Value, text: string) => boolean> = {
  is: (value, wanted) =>
    Array.isArray(wanted)
      ? wanted.length === 0 ||
        (Array.isArray(value)
          ? value.some((one) => wanted.includes(one))
          : wanted.includes(String(value ?? "")))
      : value === wanted || (wanted === false && blank(value)),
  not: (value, wanted) =>
    !TEST.is(value, wanted, "") || (Array.isArray(wanted) && wanted.length === 0),
  has: (_value, wanted, text) => text.toLowerCase().includes(String(wanted ?? "").toLowerCase()),
  empty: (value) => blank(value),
  filled: (value) => !blank(value),
  over: (value, wanted) => blank(wanted) || (!blank(value) && number(value) > Number(wanted)),
  under: (value, wanted) => blank(wanted) || (!blank(value) && number(value) < Number(wanted)),
  // A number counts days from today, so "60 days ago" stays true tomorrow.
  before: (value, wanted) =>
    blank(wanted) || (!blank(value) && daysTo(String(value)) < dayOf(wanted)),
  after: (value, wanted) =>
    blank(wanted) || (!blank(value) && daysTo(String(value)) > dayOf(wanted)),
};
const dayOf = (wanted: Value) => (typeof wanted === "number" ? wanted : daysTo(String(wanted)));

export const passes = (data: Data, row: Row, filter: Filter): boolean => {
  const field = fieldAt(data, row.rec.kind, filter.field, row.list?.id);
  if (!field) return true;
  const value = valueOf(data, row, filter.field);
  return TEST[filter.op](
    value,
    filter.value,
    filter.op === "has" ? textOf(data, field, value) : "",
  );
};

/** What a search on the page looks through: the name and everything the columns say. */
function said(data: Data, row: Row, paths: string[]): string {
  return [row.rec.name, row.rec.values.email, row.rec.values.domain]
    .concat(
      paths.map((path) => {
        const field = fieldAt(data, row.rec.kind, path, row.list?.id);
        return field ? textOf(data, field, valueOf(data, row, path)) : "";
      }),
    )
    .join(" ")
    .toLowerCase();
}

export function sorted(data: Data, rows: Row[], sort: Sort[]): Row[] {
  if (sort.length === 0) return rows;
  const keys = sort.map(({ field: path, dir }) => {
    const values = new Map(
      rows.map((row) => {
        const field = fieldAt(data, row.rec.kind, path, row.list?.id);
        return [row.key, { field, value: valueOf(data, row, path) }];
      }),
    );
    return { values, dir };
  });
  return [...rows].sort((a, b) => {
    for (const { values, dir } of keys) {
      const [x, y] = [values.get(a.key), values.get(b.key)];
      if (!x?.field || !y) continue;
      // What is empty stands last in both directions.
      if (blank(x.value) !== blank(y.value)) return blank(x.value) ? 1 : -1;
      const by = compareValues(data, x.field, x.value, y.value);
      if (by !== 0) return dir === "up" ? by : -by;
    }
    return a.rec.name.localeCompare(b.rec.name);
  });
}

export function rowsFor(data: Data, view: View, search = ""): Row[] {
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const paths = view.columns.map((column) => column.field);
  const rows = rowsOn(data, view.page).filter(
    (row) =>
      view.filters.every((filter) => passes(data, row, filter)) &&
      (words.length === 0 || words.every((word) => said(data, row, paths).includes(word))),
  );
  return sorted(data, rows, view.sort);
}

/** Records by name, for a picker. */
export const namedLike = (records: Rec[], query: string): Rec[] =>
  records.filter((rec) => rec.name.toLowerCase().includes(query.trim().toLowerCase()));
