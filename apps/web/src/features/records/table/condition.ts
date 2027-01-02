import { addDays, periodDays, wholeDay, type Day } from "@/lib/days";
import { invalid } from "@/features/records/refused";
import { readAmount, readMoney } from "@/lib/amounts";
import { kindsOf } from "@/sync/records/columns";
import { ownType, readValue } from "@/sync/records/reading";
import type { Column, Field, FieldType, Query } from "@/sync/records/types";

export type Condition = NonNullable<Query["where"]>[number];
export type Operator = Condition["is"];
/** One condition of a table as somebody builds it. Without a value it asks for nothing yet. */
export type Filter = {
  id: string;
  /** What the list is asked about, see `Column.asks`. */
  field: string;
  is: Operator;
  /** Texts, numbers as they are typed, days, periods, yes or no, or the IDs of those chosen. */
  value: string | number | boolean | string[];
  /** Those that say nothing there fit too. */
  orEmpty?: boolean;
  /** The view has it by itself, so it always counts. */
  isOfView?: boolean;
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
  ...{ more_than_ago: "is more than", more_than_away: "is more than", during: "is" },
  ...{ empty: "is empty", filled: "is filled in" },
};

/** What an operator compares with. Those with the same can take over the value of each other. */
const compares: Record<Operator, "text" | "chosen" | "amount" | "day" | "count" | "period" | ""> = {
  ...({ contains: "text", is: "chosen", is_not: "chosen", during: "period" } as const),
  ...({ more_than: "amount", less_than: "amount", before: "day", after: "day" } as const),
  ...({
    in_last: "count",
    in_next: "count",
    more_than_ago: "count",
    more_than_away: "count",
  } as const),
  ...({ empty: "", filled: "" } as const),
};
/** Whether it compares with so many days, counted from today. */
export const counts = (is: Operator) => compares[is] === "count";
/** What a field is asked about, whatever type it has: one of several, days, an amount or a text. */
export const asksAbout = (operators: Operator[]) =>
  operators.includes("is")
    ? "chosen"
    : operators.includes("during")
      ? "days"
      : operators.includes("more_than")
        ? "amount"
        : "text";
/** Whether the days of the field can lie ahead. */
export const liesAhead = (operators: Operator[]) => operators.includes("in_next");

/** Nothing stands behind how it asks. */
export const saysAll = ({ is }: Pick<Filter, "is">) => is === "empty" || is === "filled";
/** It asks nothing, because it has no value yet. */
export const isBlank = ({ is, value }: Filter) =>
  !saysAll({ is }) &&
  typeof value !== "boolean" &&
  (typeof value === "number"
    ? value < 1
    : !(typeof value === "string" ? value.trim() : value).length);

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

/** Every list compares amounts in the currency of the workspace, so one in another says nothing. */
const isElsewhere = (is: Extract<FieldType, { type: "money" }>, typed: string) => {
  const read = readMoney(typed);
  return typeof read !== "string" && !!read.currency && read.currency !== is.currencies[0];
};
/** Why nothing can be compared with what somebody typed. */
export function whyNot(is: FieldType, typed: string): string | undefined {
  if (!typed.trim() || amountFrom(is, typed) !== undefined) return undefined;
  if (is.type !== "money") return invalid({ type: "number", whole: false });
  if (isElsewhere(is, typed)) return `Values are compared in ${is.currencies[0]!}.`;
  return typeof readMoney(typed) === "string"
    ? invalid(is, typed)
    : "Write one amount, such as 7,200.";
}
/** What an amount is compared with. Nothing if what somebody typed is none. */
export function amountFrom(is: FieldType, typed: string) {
  if (is.type === "money") return isElsewhere(is, typed) ? undefined : readAmount(typed);
  const number = readValue({ type: "number", whole: false }, typed);
  return typeof number === "number" ? number : undefined;
}

/** With how many stars a rating can be compared, so that some are left on that side. */
export const starsFor = (is: Operator) => (is === "less_than" ? [2, 3, 4, 5] : [1, 2, 3, 4]);

type About = Pick<Column, "is" | "asks" | "made" | "needed">;
/** Whether nothing at all is something that the field can say. */
export const canBeEmpty = ({ made, needed }: About) => !made && !needed;
/** Whether nothing at all could be an answer that this condition leaves out. */
export const takesEmpty = (column: About, { is }: Filter) =>
  // Whoever never answered a yes or no fits "no" already.
  canBeEmpty(column) &&
  column.is.type !== "yes_no" &&
  is !== "is_not" &&
  is !== "empty" &&
  is !== "filled";

/** The same question in another way. It keeps the value where that makes sense there too. */
function turned(filter: Filter, is: Operator): Filter {
  if (compares[is] === compares[filter.is]) return { ...filter, is };
  return { ...filter, is, value: compares[is] === "chosen" ? [] : "" };
}
/** In the order of time, and what needs no value stands last. */
const order: Operator[] = [
  ...(["contains", "is", "is_not", "more_than", "less_than"] as const),
  ...(["during", "in_next", "in_last", "more_than_ago", "more_than_away"] as const),
  ...(["before", "after", "empty", "filled"] as const),
];
/** The ways in which a field can be asked, and what the filter becomes with each. */
export const waysOf = (operators: Operator[], filter: Filter) =>
  order
    .filter((is) => operators.includes(is))
    // Few ask for it, so it has to be typed, and stands here once somebody did.
    .filter((is) => is !== "more_than_away" || filter.is === is)
    .map((is) => ({
      is,
      name:
        { more_than_ago: "is more than … ago", more_than_away: "is more than … away" }[
          is as string
        ] ?? words[is],
      to: turned(filter, is),
    }));

/** A new condition about a field, which only needs its value. */
export function newFilter({ is: type, asks }: About, operators: Operator[]): Filter {
  const is = operators.includes("during") ? "during" : operators[0]!;
  // Of the two answers it starts with the one that people look for.
  const value = type.type === "yes_no" ? true : is === "is" ? [] : "";
  return { id: crypto.randomUUID(), field: asks, is, value };
}
/** The same condition about another field. What makes no sense there is asked for again. */
export function about(
  filter: Filter,
  [from, before]: [About, Operator[]],
  [to, after]: [About, Operator[]],
): Filter {
  const isSame =
    from.is.type === to.is.type &&
    to.is.type !== "choice" &&
    (ownType(from.is) === "rating") === (ownType(to.is) === "rating") &&
    (from.is.type !== "link" ||
      to.is.type !== "link" ||
      kindsOf(from.is).join() === kindsOf(to.is).join()) &&
    before.join() === after.join();
  return isSame ? { ...filter, field: to.asks } : { ...newFilter(to, after), id: filter.id };
}

/**
 * What the instance is asked. Whatever somebody gave no value yet asks nothing. What asks for
 * something that is not there stays as it is, and then nobody is listed, see `missingIn`.
 */
export function conditionsOf(
  filters: Filter[],
  columnOf: (field: string) => About | undefined,
): Condition[] {
  return filters.flatMap((filter): Condition[] => {
    const { field, is, value, orEmpty } = filter;
    const column = columnOf(field);
    // A view asks by what options mean. Without any of them it has no value, and still asks.
    if (isBlank(filter)) return filter.isOfView ? [{ field, is, value: [] }] : [];
    if (is === "empty" || is === "filled") return [{ field, is }];
    const more = orEmpty && column && takesEmpty(column, filter) ? { or_empty: true } : {};
    if (Array.isArray(value))
      return [{ field, is, value: value.length > 1 ? value : value[0], ...more }];
    if (typeof value !== "string") return [{ field, is, value, ...more }];
    if (compares[is] !== "amount") {
      return [{ field, is, value: value.trim(), ...more }];
    }
    return [{ field, is, value: (column && amountFrom(column.is, value)) ?? value, ...more }];
  });
}

/** Those that somebody added to the ones of the view. */
export const ownOf = (filters: Filter[]) => filters.filter(({ isOfView }) => !isOfView);
/** What the list is asked with them. With `isAny` one of those that somebody added is enough. */
export function askedWith(
  filters: Filter[],
  isAny: boolean,
  columnOf: Parameters<typeof conditionsOf>[1],
): { where: Condition[]; any: Condition[] } {
  const any = isAny ? conditionsOf(ownOf(filters), columnOf) : [];
  if (any.length < 2) return { where: conditionsOf(filters, columnOf), any: [] };
  return {
    where: conditionsOf(
      filters.filter(({ isOfView }) => isOfView),
      columnOf,
    ),
    any,
  };
}

/**
 * What a new record starts with, so that it stays in the table in which somebody adds it: every
 * value that a condition names alone.
 */
export function valuesOf(filters: Filter[]): Record<string, string> {
  return Object.fromEntries(
    filters.flatMap(({ field, is, value }) => {
      // Where nobody said yes is a no already.
      const named = value === true ? ["true"] : value;
      return is === "is" && Array.isArray(named) && named.length === 1 ? [[field, named[0]!]] : [];
    }),
  );
}
