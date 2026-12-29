// PROTOTYPE ONLY. What a value is in plain text, how two of them compare, how they add up, and
// what somebody typed means. fields.tsx draws and edits them.
import { PEOPLE } from "../../data";
import { addDays, daysTo, dayLabel, readDate, shortDate, TODAY } from "./dates";
import { STRENGTHS } from "./derive";
import {
  blank,
  recordIn,
  type Calc,
  type Data,
  type Field,
  type FieldType,
  type Op,
  type Value,
} from "./model";
import { wordsOf } from "./rich-text";
import { currencySaid, euro, isMoney, ours, price, total } from "./schema";

export const optionOf = (field: Field, id: Value) =>
  field.options?.find((option) => option.id === id);

const nameOf = (id: Value) => PEOPLE.find((person) => person.id === id)?.name ?? "";

export function textOf(data: Data, field: Field, value: Value): string {
  if (blank(value)) return "";
  switch (field.type) {
    case "select":
    case "status":
      return optionOf(field, value)?.name ?? "";
    case "multi":
      return (Array.isArray(value) ? value : [])
        .map((id) => optionOf(field, id)?.name ?? "")
        .join(", ");
    case "user":
      return nameOf(value);
    case "record":
      return recordIn(data, String(value))?.name ?? "";
    case "records":
      return (Array.isArray(value) ? value : [])
        .map((ref) => recordIn(data, ref)?.name ?? "")
        .join(", ");
    case "money":
    case "value":
      return price(value);
    case "date":
      return dayLabel(String(value));
    case "step":
      return data.tasks[String(value)]?.title ?? "";
    case "check":
      return value === true ? "Yes" : "No";
    case "rating":
      return `${String(value)} of 5`;
    case "number":
      return Number(value).toLocaleString("en-GB");
    case "days":
      return `${String(value)} ${value === 1 ? "day" : "days"}`;
    default:
      return Array.isArray(value) ? value.join(", ") : String(value);
  }
}

/** For a spreadsheet: numbers and dates as they are, the rest as text. */
export const exportOf = (data: Data, field: Field, value: Value): string =>
  field.type === "date"
    ? String(value ?? "").slice(0, 10)
    : isMoney(value)
      ? String(total(value))
      : typeof value === "number"
        ? String(value)
        : textOf(data, field, value);

/** The order of options is the one they are listed in, so stages sort as the pipeline runs. */
export function compareValues(data: Data, field: Field, a: Value, b: Value): number {
  switch (field.type) {
    case "number":
    case "money":
    case "value":
    case "days":
    case "rating":
      return ours(a) - ours(b);
    case "check":
      return Number(a === true) - Number(b === true);
    case "status":
    case "select": {
      const at = (value: Value) => field.options?.findIndex((option) => option.id === value) ?? -1;
      return at(a) - at(b);
    }
    case "strength":
      return STRENGTHS.indexOf(a as "None") - STRENGTHS.indexOf(b as "None");
    case "step":
      return (data.tasks[String(a)]?.due ?? "9").localeCompare(data.tasks[String(b)]?.due ?? "9");
    case "date":
      return String(a ?? "").localeCompare(String(b ?? ""));
    default:
      return textOf(data, field, a).localeCompare(textOf(data, field, b));
  }
}

const isNumber = (type: FieldType) => ["number", "money", "value", "days"].includes(type);
export const alignsRight = (field: Field): boolean => isNumber(field.type);
/** What the rows of a table can be put into groups by, and the lanes of a board. */
export const groups = (field: Field): boolean =>
  ["status", "select", "user", "strength", "check", "rating", "record"].includes(field.type);

/** Sorted up and sorted down, in the words of what is sorted. */
export function sortWords(field: Field): [up: string, down: string] {
  switch (field.type) {
    case "number":
    case "money":
    case "value":
    case "days":
      return ["Smallest first", "Largest first"];
    case "rating":
      return ["Lowest first", "Highest first"];
    case "date":
      return ["Earliest first", "Latest first"];
    case "step":
      return ["Due soonest first", "Due latest first"];
    case "strength":
      return ["Weakest first", "Strongest first"];
    case "check":
      return ["No first", "Yes first"];
    case "status":
    case "select":
      return ["First to last", "Last to first"];
    default:
      return ["A to Z", "Z to A"];
  }
}

/** What a column can show at its foot. */
export const calcsFor = (field: Field): Calc[] =>
  isNumber(field.type)
    ? ["sum", "average", "count", "share", "empty"]
    : field.type === "rating"
      ? ["average", "count", "share", "empty"]
      : ["count", "share", "empty"];
export const CALC_NAME: Record<Calc, string> = {
  count: "Count",
  sum: "Sum",
  average: "Average",
  share: "Percent filled in",
  empty: "Count empty",
  filled: "Count filled in",
};
export function calculate(field: Field, calc: Calc, values: Value[]): string {
  // No money is nothing filled in, also where it was added up from nothing.
  const none = (value: Value) =>
    blank(value) || ((field.type === "money" || field.type === "value") && total(value) === 0);
  const filled = values.filter((value) => !none(value));
  if (calc === "count") return values.length.toLocaleString("en-GB");
  if (calc === "empty") return `${String(values.length - filled.length)} empty`;
  if (calc === "share")
    return `${String(values.length ? Math.round((filled.length / values.length) * 100) : 0)}% filled in`;
  if (calc === "filled") return `${String(filled.length)} filled`;
  const sum = filled.reduce<number>((all, value) => all + ours(value), 0);
  const result = calc === "sum" ? sum : filled.length ? sum / filled.length : 0;
  return field.type === "money" || field.type === "value"
    ? euro(result)
    : (field.type === "rating" ? Number(result.toFixed(1)) : Math.round(result)).toLocaleString(
        "en-GB",
      );
}

export const OPS: Record<FieldType, Op[]> = {
  text: ["has", "empty", "filled"],
  long: ["has", "empty", "filled"],
  email: ["has", "empty", "filled"],
  phone: ["has", "empty", "filled"],
  link: ["has", "empty", "filled"],
  number: ["over", "under", "empty", "filled"],
  money: ["over", "under", "empty", "filled"],
  value: ["over", "under", "empty", "filled"],
  days: ["over", "under"],
  date: ["before", "past", "during", "coming", "after", "empty", "filled"],
  rating: ["over", "under", "empty", "filled"],
  select: ["is", "not", "empty", "filled"],
  multi: ["is", "not", "empty", "filled"],
  status: ["is", "not", "empty", "filled"],
  user: ["is", "not", "empty", "filled"],
  record: ["is", "not", "empty", "filled"],
  records: ["is", "not", "empty", "filled"],
  strength: ["is", "not"],
  check: ["is"],
  step: ["empty", "filled"],
};
export const OP_NAME: Record<Op, string> = {
  is: "is",
  not: "is not",
  has: "contains",
  empty: "is empty",
  filled: "is filled in",
  over: "is more than",
  under: "is less than",
  before: "is before",
  after: "is after",
  past: "is in the last",
  coming: "is in the next",
  during: "is",
};

/** Stretches of time somebody names, from the first day to the last. */
export const PERIODS = [
  "today",
  "tomorrow",
  "this week",
  "last week",
  "next week",
  "this month",
  "last month",
  "next month",
  "this quarter",
  "last quarter",
  "next quarter",
  "this year",
  "last year",
] as const;
export function periodDays(period: string): [first: string, last: string] {
  if (period === "today") return [TODAY, TODAY];
  if (period === "tomorrow") return [addDays(TODAY, 1), addDays(TODAY, 1)];
  const [which = "this", size = "week"] = period.split(" ");
  const by = which === "last" ? -1 : which === "next" ? 1 : 0;
  if (size === "week") {
    const monday = addDays(TODAY, -((new Date(`${TODAY}T00:00:00Z`).getUTCDay() + 6) % 7));
    return [addDays(monday, by * 7), addDays(monday, by * 7 + 6)];
  }
  const [year = 2026, month = 1] = TODAY.split("-").map(Number);
  const months = size === "month" ? 1 : size === "quarter" ? 3 : 12;
  const start = Math.floor((month - 1) / months) * months + by * months;
  const day = (from: number) => new Date(Date.UTC(year, from, 1)).toISOString().slice(0, 10);
  return [day(start), addDays(day(start + months), -1)];
}

/** What a condition on a date counts from: "60 days ago", or the date itself, since a view that
 *  is kept means that day for good and not "Friday". */
export const relativeDay = (value: Value): string =>
  typeof value !== "number"
    ? blank(value)
      ? ""
      : shortDate(String(value))
    : value === 0
      ? "today"
      : value < 0
        ? `${String(-value)} days ago`
        : `in ${String(value)} days`;

const amount = (text: string) => {
  const clean = currencySaid(text).rest.replace(/[\s,]/g, "").toLowerCase();
  const found = /^(\d+(?:\.\d+)?)(k)?$/.exec(clean);
  return found ? Number(found[1]) * (found[2] ? 1000 : 1) : undefined;
};

/** What was typed as a value, `null` for nothing, or `undefined` when it makes no sense. */
export function readValue(field: Field, text: string): Value {
  const said = text.trim();
  if (!said) return null;
  switch (field.type) {
    case "number":
    case "money":
    case "days":
      return amount(said);
    case "rating": {
      const found = Number(/^[0-5]/.exec(said)?.[0]);
      return Number.isNaN(found) ? undefined : found || null;
    }
    case "check":
      return /^(yes|y|true|1|x)$/i.test(said)
        ? true
        : /^(no|n|false|0)$/i.test(said)
          ? false
          : undefined;
    case "value": {
      const found = amount(said);
      const { currency } = currencySaid(said);
      return found === undefined
        ? undefined
        : { once: found, monthly: 0, months: 12, ...(currency ? { currency } : {}) };
    }
    case "date":
      return readDate(said);
    case "email":
      return /^\S+@\S+\.\S+$/.test(said) ? said.toLowerCase() : undefined;
    default:
      return said;
  }
}

export const isLate = (day: string | undefined): boolean => day !== undefined && daysTo(day) < 0;

/** The gist of an email or a note on one line, without the greeting and the name under it. */
export function gistOf(body: string): string {
  const [first = "", ...rest] = wordsOf(body).split(/\n+/);
  const greeting = /^(Hi|Hello|Dear|Good morning)\b.*,$/.test(first);
  const lines = greeting ? rest : [first, ...rest];
  if (lines.length > 1 && /^\S+$/.test(lines.at(-1) ?? "")) lines.pop();
  // The points of a list have no full stop of their own.
  const text = lines
    .map((line, at) => (at < lines.length - 1 && /[\p{L}\p{N}]$/u.test(line) ? `${line}.` : line))
    .join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
