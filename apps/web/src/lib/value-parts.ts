import { readMoney, totalOf, typeMoney, type Money, type Refused } from "./amounts";

/** What somebody typed in each of the four fields of a value. */
export type ValueParts = { once: string; monthly: string; months: string; currency: string };
export type TypedPart = "once" | "monthly" | "months";

const grouped = (amount = "") => amount.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ",");
/** The fields of an amount. One that says no currency is in the first of these. */
export function partsOf(value: Money, currencies: string[]): ValueParts {
  const { once, monthly, months, currency = currencies[0] ?? "" } = value;
  return {
    once: grouped(once),
    monthly: grouped(monthly),
    months: String(monthly === undefined ? 12 : (months ?? 12)),
    currency,
  };
}
/** The same for the text of a cell. A text that is no amount stands in the first field, to be changed. */
export function partsIn(text: string, currencies: string[]): ValueParts {
  const read = text.trim() ? readMoney(text) : {};
  if (typeof read !== "string") return partsOf(read, currencies);
  return { ...partsOf({}, currencies), once: text };
}

/** What the fields come to, or which of them says nothing that can be understood. */
export type ReadParts = { value: Money | undefined } | { wrong: TypedPart; why: Refused };
/**
 * Each field is read by the one rule for amounts. So "7,200 a year" in the monthly one is 600, and
 * "600 a month" is monthly also in the one for what is paid once.
 */
export function readParts({ once, monthly, months, currency }: ValueParts): ReadParts {
  const each = readMoney(`1 a month for ${months.trim() || "12"}`);
  let isAsked = false;
  /** An amount for some months that says no number of them has that of its field. */
  const read = (text: string) => {
    const own = text.trim() ? readMoney(text) : {};
    if (typeof own === "string" || own.monthly === undefined) return own;
    // It would have two of them.
    if (typeof readMoney(`${text} for 12`) === "string") return own;
    isAsked = true;
    return typeof each === "string" ? own : { ...own, months: each.months! };
  };
  const [first, second] = [read(once), read(monthly)];
  if (typeof first === "string") return { wrong: "once", why: first };
  if (typeof second === "string") return { wrong: "monthly", why: second };
  const isPlain = second.once !== undefined && second.monthly === undefined;
  const { once: amount, ...others } = second;
  const beside: Money = isPlain ? { ...others, monthly: amount! } : second;
  // Two fields that both say what is paid once, or each month.
  if ((["once", "monthly", "currency"] as const).some((part) => first[part] && beside[part]))
    return { wrong: "monthly", why: "not_an_amount" };
  const value: Money = { currency, ...first, ...beside };
  // Nothing each month is nothing for any number of months.
  if (value.monthly !== undefined && !Number(value.monthly)) {
    value.once ??= "0";
    delete value.monthly;
    delete value.months;
  }
  if (value.monthly !== undefined && (isAsked || value.months === undefined)) {
    if (typeof each === "string") return { wrong: "months", why: "months" };
    value.months = each.months!;
  }
  const isEmpty = value.once === undefined && value.monthly === undefined;
  return { value: isEmpty ? undefined : value };
}

/** The text that a cell keeps for these fields. What cannot be read stays as it was typed. */
export function textIn(parts: ValueParts): string {
  const read = readParts(parts);
  if ("value" in read) return read.value ? typeMoney(read.value) : "";
  const { once, monthly, months, currency } = parts;
  const all = [
    once.trim(),
    monthly.trim() && `${monthly.trim()}/month for ${months.trim()} months`,
  ];
  return `${currency} ${all.filter(Boolean).join(" + ")}`;
}

/** What an amount is worth in another currency, rounded to cents. `rate` is an exact text. */
export function worthAt(value: Money, rate: string): string {
  const exact = (text: string) => {
    const [whole = "0", decimals = ""] = text.split(".");
    return { digits: BigInt(whole + decimals), places: decimals.length };
  };
  const [total, by] = [exact(totalOf(value)), exact(rate)];
  const [product, places] = [total.digits * by.digits, total.places + by.places];
  const unit = 10n ** BigInt(Math.max(0, places - 2));
  const cents = places < 2 ? product * 10n ** BigInt(2 - places) : (product + unit / 2n) / unit;
  const text = String(cents).padStart(3, "0");
  return `${text.slice(0, -2)}.${text.slice(-2)}`;
}
