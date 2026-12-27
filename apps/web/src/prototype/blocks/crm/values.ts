// PROTOTYPE ONLY. What a value is in plain text, how two of them compare, how they add up, and
// what somebody typed means. fields.tsx draws and edits them.
import { PEOPLE } from "../../data";
import { daysTo, dayLabel, readDate } from "./dates";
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
import { euro, isMoney, total } from "./schema";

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
      return euro(total(value));
    case "date":
      return dayLabel(String(value));
    case "step":
      return data.tasks[String(value)]?.title ?? "";
    case "check":
      return value === true ? "Yes" : "No";
    case "number":
      return Number(value).toLocaleString("en-GB");
    case "days":
      return `${String(value)} ${value === 1 ? "day" : "days"}`;
    default:
      return String(value);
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
    case "check":
      return total(a) - total(b);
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

/** What a column can show at its foot. */
export const calcsFor = (field: Field): Calc[] =>
  isNumber(field.type)
    ? ["sum", "average", "count", "empty", "filled"]
    : ["count", "empty", "filled"];
export const CALC_NAME: Record<Calc, string> = {
  count: "Count",
  sum: "Sum",
  average: "Average",
  empty: "Empty",
  filled: "Filled in",
};
export function calculate(field: Field, calc: Calc, values: Value[]): string {
  const filled = values.filter((value) => !blank(value));
  if (calc === "count") return values.length.toLocaleString("en-GB");
  if (calc === "empty") return `${String(values.length - filled.length)} empty`;
  if (calc === "filled") return `${String(filled.length)} filled`;
  const sum = filled.reduce<number>((all, value) => all + total(value), 0);
  const result = calc === "sum" ? sum : filled.length ? sum / filled.length : 0;
  return field.type === "money" || field.type === "value"
    ? euro(result)
    : Math.round(result).toLocaleString("en-GB");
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
  date: ["before", "after", "empty", "filled"],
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
  over: "is over",
  under: "is under",
  before: "is before",
  after: "is after",
};

/** "60 days ago", "In 30 days", or a date. */
export const relativeDay = (value: Value): string =>
  typeof value !== "number"
    ? blank(value)
      ? ""
      : dayLabel(String(value))
    : value === 0
      ? "today"
      : value < 0
        ? `${String(-value)} days ago`
        : `in ${String(value)} days`;

const amount = (text: string) => {
  const clean = text.replace(/[€\s,]/g, "").toLowerCase();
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
    case "value": {
      const found = amount(said);
      return found === undefined ? undefined : { once: found, monthly: 0, months: 12 };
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
  const [first = "", ...rest] = body.trim().split(/\n+/);
  const greeting = /^(Hi|Hello|Dear|Good morning)\b.*,$/.test(first);
  const lines = greeting ? rest : [first, ...rest];
  if (lines.length > 1 && /^\S+$/.test(lines.at(-1) ?? "")) lines.pop();
  const text = lines.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
