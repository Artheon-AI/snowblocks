// PROTOTYPE ONLY. Which records a view shows and in which order: its filters, its sorting and
// what was typed in the page's search.
import { daysTo } from "./dates";
import { valueOf, type Row } from "./derive";
import { emailsOf, manyOf, phonesOf } from "./many";
import { compareValues, periodDays, textOf } from "./values";
import {
  blank,
  recordIn,
  recordsOf,
  type Data,
  type Filter,
  type Op,
  type PageId,
  type Sort,
  type Value,
  type View,
  kindOnPage,
} from "./model";
import { fieldAt, isMoney, ours } from "./schema";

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

const number = (value: Value) => (isMoney(value) ? ours(value) : Number(value));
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
  past: (value, wanted) =>
    blank(wanted) || (!blank(value) && within(daysTo(String(value)), -Number(wanted), 0)),
  coming: (value, wanted) =>
    blank(wanted) || (!blank(value) && within(daysTo(String(value)), 0, Number(wanted))),
  during: (value, wanted) => {
    if (blank(wanted)) return true;
    const [first, last] = periodDays(String(wanted));
    const day = String(value ?? "").slice(0, 10);
    return day >= first && day <= last;
  },
};
const within = (day: number, from: number, to: number) => day >= from && day <= to;
const dayOf = (wanted: Value) => (typeof wanted === "number" ? wanted : daysTo(String(wanted)));

/** A condition nobody finished asks for nothing, so it hides nothing. */
export const asks = (filter: Filter): boolean =>
  filter.parts
    ? filter.parts.some(asks)
    : filter.op === "empty" || filter.op === "filled" || !blank(filter.value);

/** The filters without what nobody finished. A chip with one condition left is that condition. */
export const finished = (filters: Filter[]): Filter[] =>
  filters.filter(asks).map((filter) => {
    if (!filter.parts) return filter;
    const [one, ...rest] = finished(filter.parts);
    return one && rest.length === 0
      ? { ...one, id: filter.id }
      : { ...filter, parts: one ? [one, ...rest] : [] };
  });

export const passesAll = (
  data: Data,
  row: Row,
  filters: Filter[],
  match: View["match"] = "all",
): boolean => {
  const real = filters.filter(asks);
  return match === "any" && real.length > 0
    ? real.some((filter) => passes(data, row, filter))
    : real.every((filter) => passes(data, row, filter));
};

export const passes = (data: Data, row: Row, filter: Filter): boolean => {
  if (filter.parts) return passesAll(data, row, filter.parts, filter.match);
  const field = fieldAt(data, row.rec.kind, filter.field, row.list?.id);
  if (!field) return true;
  // A contact is found by any of their addresses, numbers and companies.
  const many = row.rec.kind === "person" && ["is", "not", "has"].includes(filter.op);
  const value = valueOf(data, row, (many && manyOf(filter.field)) || filter.field);
  if (filter.orEmpty && blank(value)) return true;
  return TEST[filter.op](
    value,
    filter.value,
    filter.op === "has" ? textOf(data, field, value) : "",
  );
};

/** What a search on the page looks through: the name and everything the columns say. */
function said(data: Data, row: Row, paths: string[]): string {
  return [row.rec.name, ...emailsOf(row.rec), ...phonesOf(row.rec), row.rec.values.domain]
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
      passesAll(data, row, view.filters, view.match) &&
      (words.length === 0 || words.every((word) => said(data, row, paths).includes(word))),
  );
  return sorted(data, rows, view.sort);
}
