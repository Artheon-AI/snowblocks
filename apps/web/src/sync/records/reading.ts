import { readMoney, type Money } from "@/lib/amounts";
import { isDay, readDay, type Day } from "@/lib/days";
import { chosen } from "./newcomers";
import type { Field, FieldType } from "./types";

/** Which of its types a field that the team added has. Nothing for a field of Snowblocks. */
export const ownType = (is: FieldType) => ("own_type" in is && (is as Field).own_type) || undefined;
/** Whether it is a choice of which a record can have several. They stand in one cell together. */
export const isSeveral = (is: FieldType) => ownType(is) === "several";

/** The currency of an amount that says none. */
export const currencyOf = (is: Extract<FieldType, { type: "money" }>, before: unknown) =>
  (before as Money | null | undefined)?.currency ?? is.currencies[0] ?? "";

/** 12,000 and 12 000 are clear. 1,5 could be either, so somebody has to write it again. */
const grouped = /^-?\d{1,3}([, \u00a0\u2009\u202f])\d{3}(\1\d{3})*(\.\d+)?$/;
const plain = /^-?(\d+\.?\d*|\.\d+)$/;
function readNumber(typed: string) {
  const [, text = "", thousands] = /^(.*?)(\s?k)?$/is.exec(typed)!;
  if (!plain.test(text) && !grouped.test(text)) return undefined;
  // By its digits, because a product such as 1.005 times 1,000 is not exact.
  const digits = text.replace(/[^\d.-]/g, "");
  const number = Number(`${digits}${thousands ? "e3" : ""}`);
  return Math.abs(number) <= Number.MAX_SAFE_INTEGER ? number : undefined;
}
function readOwnMoney(
  is: Extract<FieldType, { type: "money" }>,
  typed: string,
  before: unknown,
): Money | undefined {
  const read = readMoney(typed);
  const currency = currencyOf(is, before);
  if (typeof read === "string" || read.monthly !== undefined) return undefined;
  const isKnown = [undefined, currency, ...is.currencies].includes(read.currency);
  return isKnown ? { currency, ...read } : undefined;
}

/**
 * What somebody typed or pasted for a field, as it is saved, by the one rule that a cell, a window,
 * a paste and a filter have. Null if it is empty, and nothing if it cannot be read: `invalid` has
 * the words for that. What is chosen from a list comes as its ID.
 *
 * `crates/actions/src/record/values.json` has the rule as a table, which the server tests too.
 */
export function readValue(
  is: FieldType,
  text: string,
  {
    before,
    today,
    isPast = false,
  }: {
    /** What was there. An amount without a currency stays in that of this one. */
    before?: unknown;
    /** Which day it is in the workspace. Without it a day is read only as `2026-12-27`. */
    today?: Day;
    /** Only days until today make sense there. */
    isPast?: boolean;
  } = {},
): unknown {
  const typed = text.trim();
  if (!typed) return null;
  if (ownType(is) === "rating") {
    const [, stars] = /^([0-5])(?: of 5| stars?)?$/i.exec(typed) ?? [];
    return stars && (Number(stars) || null);
  }
  switch (is.type) {
    case "number":
      return readNumber(typed);
    case "money": {
      if (ownType(is)) return readOwnMoney(is, typed, before);
      const read = readMoney(typed);
      return typeof read === "string" ? undefined : { currency: currencyOf(is, before), ...read };
    }
    case "date":
      if (isDay(typed)) return typed;
      return today && readDay(typed, today, isPast);
    case "yes_no":
      if (/^(yes|y|true|1|x)$/i.test(typed)) return true;
      return /^(no|n|false|0)$/i.test(typed) ? false : undefined;
    case "choice":
      return chosen(typed);
    default:
      return typed;
  }
}
