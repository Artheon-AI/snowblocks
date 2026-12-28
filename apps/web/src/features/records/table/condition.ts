import { valueFrom } from "@/sync/records/columns";
import type { Field, FieldType, Query } from "@/sync/records/types";

export type Condition = NonNullable<Query["where"]>[number];
export type Operator = Condition["is"];
/** The most conditions that one list can have. */
export const MOST = 20;
const MOST_DAYS = 36_500;
const LONGEST = 200;

/** How a list can be asked about a field. The whole name of a contact is no field of its own. */
export function operatorsOf(fields: Field[], asks: string): Operator[] {
  const all = fields.flatMap((field) => [field, ...(field.parts ?? [])]);
  const found = all.find(({ field }) => field === asks);
  return found?.operators ?? (asks === "name" ? ["contains", "empty", "filled"] : []);
}
/** The one that people mean most often. */
export const firstOf = (operators: Operator[]) =>
  operators.includes("in_last") ? "in_last" : operators[0]!;

/** The same words as in the command line. */
export const words: Record<Operator, string> = {
  contains: "contains",
  is: "is",
  is_not: "is not",
  more_than: "more than",
  less_than: "less than",
  before: "before",
  after: "after",
  in_last: "in the last",
  more_than_ago: "more than … ago",
  empty: "is empty",
  filled: "is filled in",
};
/** What an operator needs to be asked with. */
export function needOf(is: Operator): "nothing" | "days" | "value" {
  if (is === "empty" || is === "filled") return "nothing";
  return is === "in_last" || is === "more_than_ago" ? "days" : "value";
}
/** What stands before the value, and what comes after it. */
export function around(is: Operator, value: string): [before: string, after: string] {
  const after = needOf(is) === "days" ? (value === "1" ? "day" : "days") : "";
  return is === "more_than_ago" ? ["more than", `${after} ago`] : [words[is], after];
}

/** A condition that can be sent. Nothing if there is no value yet, or why it cannot be one. */
export function conditionOf(
  field: string,
  type: FieldType["type"],
  is: Operator,
  text: string,
): { condition: Condition } | { problem: string } | undefined {
  const [need, typed] = [needOf(is), text.trim()];
  if (need === "nothing") return { condition: { field, is } };
  if (!typed) return undefined;
  if (need === "days") {
    const days = Number(typed);
    return Number.isInteger(days) && days >= 1 && days <= MOST_DAYS
      ? { condition: { field, is, value: days } }
      : { problem: "Write a number of days from 1 to 36,500." };
  }
  if (type === "number") {
    const value = valueFrom({ type, whole: false }, typed);
    return typeof value === "number"
      ? { condition: { field, is, value } }
      : { problem: "Write a number, such as 50." };
  }
  if (typed.length > LONGEST) return { problem: `Write up to ${String(LONGEST)} letters.` };
  return { condition: { field, is, value: typed } };
}
