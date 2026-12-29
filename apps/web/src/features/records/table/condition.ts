import { addDays, periodDays, wholeDay, type Day } from "@/lib/days";
import { valueFrom } from "@/sync/records/columns";
import type { Column, Field, Query } from "@/sync/records/types";

export type Condition = NonNullable<Query["where"]>[number];
export type Operator = Condition["is"];
/** One condition of a table as somebody builds it. Without a value it asks for nothing yet. */
export type Filter = {
  id: string;
  /** What the list is asked about, see `Column.asks`. */
  field: string;
  is: Operator;
  /** Texts, numbers as they are typed, days, periods, or the IDs of those that are chosen. */
  value: string | number | string[];
  /** Those that say nothing there fit too. */
  orEmpty?: boolean;
};
/** The most conditions that one list can have. */
export const MOST = 20;
/** The most values that one condition can have. */
export const MOST_VALUES = 100;
/** The longest text that a list can be asked for. */
export const LONGEST = 200;

/** How a list can be asked about a field. The whole name of a contact is no field of its own. */
export function operatorsOf(fields: Field[], asks: string): Operator[] {
  const all = fields.flatMap((field) => [field, ...(field.parts ?? [])]);
  const found = all.find(({ field }) => field === asks);
  return found?.operators ?? (asks === "name" ? ["contains", "empty", "filled"] : []);
}

/** What stands between the field and the value. */
export const words: Record<Operator, string> = {
  ...{ contains: "contains", is: "is", is_not: "is not" },
  ...{ more_than: "is more than", less_than: "is less than" },
  ...{ before: "is before", after: "is after" },
  ...{ in_last: "is in the last", in_next: "is in the next" },
  ...{ more_than_ago: "is more than", during: "is" },
  ...{ empty: "is empty", filled: "is filled in" },
};
/** Stretches of time that somebody names. */
export const periods = [
  ...["today", "tomorrow", "this week", "last week", "next week"],
  ...["this month", "last month", "next month"],
  ...["this quarter", "last quarter", "next quarter", "this year", "last year"],
];
/** Those that a field can be asked for. One whose days never lie ahead has none that is to come. */
export const periodsOf = (operators: Operator[]) =>
  operators.includes("in_next")
    ? periods
    : periods.filter((period) => period !== "tomorrow" && !period.startsWith("next "));
export const isBlank = ({ is, value }: Filter) =>
  is !== "empty" && is !== "filled" && (typeof value === "number" ? value < 1 : !value.length);

/** From which day to which one it asks, such as for "next month". The server has the same rules. */
export function daysAsked({ is, value }: Filter, today: Day): string {
  const days =
    is === "during" && value
      ? periodDays(String(value), today)
      : is === "in_last"
        ? [addDays(today, -Number(value)), today]
        : is === "in_next"
          ? [today, addDays(today, Number(value))]
          : undefined;
  return days ? [...new Set(days)].map(wholeDay).join(" to ") : "";
}

type About = Pick<Column, "is" | "asks" | "made" | "needed">;
const isDated = ({ is: { type } }: About) => type === "date" || type === "moment";
/** The ways in which a field can be asked, as somebody chooses one, and what each starts with. */
export function waysOf(
  column: About,
  operators: Operator[],
  now: Filter,
  today: Day,
): { is: Operator; name: string; value: Filter["value"] }[] {
  if (!isDated(column)) return operators.map((is) => ({ is, name: words[is], value: now.value }));
  const days = typeof now.value === "number" ? now.value : 30;
  const day = now.is === "before" || now.is === "after" ? now.value : today;
  const all: [Operator, string, Filter["value"]][] = [
    ["more_than_ago", "more than … ago", days],
    ["in_last", "in the last …", days],
    ["in_next", "in the next …", days],
    ["during", "in a period", "this month"],
    ["before", "before a day", day],
    ["after", "after a day", day],
    ["empty", "is empty", ""],
    ["filled", "is filled in", ""],
  ];
  return all.flatMap(([is, name, value]) => (operators.includes(is) ? [{ is, name, value }] : []));
}

/** A new condition about a field, as people mean it most often. */
export function newFilter(column: About, operators: Operator[]): Filter {
  const [id, field] = [crypto.randomUUID(), column.asks];
  // Whatever Snowblocks notes by itself is in the past, and people look for what is old.
  if (isDated(column))
    return column.made
      ? { id, field, is: "more_than_ago", value: 30 }
      : { id, field, is: "during", value: "this month" };
  return { id, field, is: operators[0]!, value: operators[0] === "is" ? [] : "" };
}

/** Whether nothing at all could be an answer that this condition leaves out. */
export const takesEmpty = ({ made, needed }: About, { is }: Filter) =>
  !made && !needed && is !== "is_not" && is !== "empty" && is !== "filled";

/** What the instance is asked. Whatever has no value yet, or none that fits, asks nothing. */
export function conditionsOf(
  filters: Filter[],
  columnOf: (field: string) => About | undefined,
): Condition[] {
  return filters.flatMap((filter): Condition[] => {
    const { field, is, value, orEmpty } = filter;
    const column = columnOf(field);
    if (!column || isBlank(filter)) return [];
    if (is === "empty" || is === "filled") return [{ field, is }];
    const more = orEmpty && takesEmpty(column, filter) ? { or_empty: true } : {};
    if (Array.isArray(value))
      return [{ field, is, value: value.length > 1 ? value : value[0], ...more }];
    if (typeof value === "number") return [{ field, is, value, ...more }];
    if (column.is.type !== "number") {
      const text = value.trim();
      return text ? [{ field, is, value: text, ...more }] : [];
    }
    const number = valueFrom(column.is, value);
    return typeof number === "number" ? [{ field, is, value: number, ...more }] : [];
  });
}

/**
 * What a new record starts with, so that it stays in the table in which somebody adds it: every
 * value that a condition names alone.
 */
export function valuesOf(filters: Filter[]): Record<string, string> {
  return Object.fromEntries(
    filters.flatMap(({ field, is, value }) =>
      is === "is" && Array.isArray(value) && value.length === 1 ? [[field, value[0]!]] : [],
    ),
  );
}
