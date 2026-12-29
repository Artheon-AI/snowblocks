import currencies from "@catalog/currencies.json";

/**
 * What an amount of money means that somebody types, such as `1,500 + 600/month for 24 months`,
 * and how it is said again. Nothing here is a float.
 *
 * `crates/actions/src/amount/examples.json` has the rule as a table. `amount.rs` beside it reads an
 * amount in the same way, and a line that is added to the table is tested in both.
 */
export type Money = {
  /** An exact text, such as `833.333333`. */
  once?: string;
  monthly?: string;
  /** For how many months, if there is an amount each month. */
  months?: number;
  /** Nothing if nobody said it. */
  currency?: string;
};
export type Refused = "not_an_amount" | "too_much" | "months";

/** Millionths of an amount. Twelve months of a price for a year are that price again. */
type Exact = bigint;
const one = 1_000_000n;
const cent = one / 100n;
const most = 999_999_999_999_990_000n;
const mostMonths = 240;

const exactOf = (text: string): Exact => {
  const [whole = "", decimals = ""] = text.split(".");
  return BigInt(whole || "0") * one + BigInt(decimals.padEnd(6, "0"));
};
/**
 * The exact text. It has no decimals, two or six. Three behind a point would mean thousands to
 * whoever types them.
 */
const textOf = (exact: Exact) => {
  const [whole, rest] = [String(exact / one), exact % one];
  if (!rest) return whole;
  return rest % cent
    ? `${whole}.${String(rest).padStart(6, "0")}`
    : `${whole}.${String(rest / cent).padStart(2, "0")}`;
};
/** Rounded to cents, as the database rounds. */
const rounded = (exact: Exact) => ((exact + cent / 2n) / cent) * cent;

/** Someone wrote something that is no amount, or could be read in two ways. */
class NotRead extends Error {
  constructor(readonly why: Refused = "not_an_amount") {
    super(why);
  }
}
const refuse = (why?: Refused): never => {
  throw new NotRead(why);
};

/** What a number says, by the one rule for a point and a comma. */
function numberOf(typed: string, thousands: boolean): Exact {
  const text = typed.replace(/\s/g, " ");
  const signs = text.replace(/\d/g, "");
  const [last = " ", others] = [signs.at(-1), signs.slice(0, -1)];
  const [behind, before] = [text.slice(text.lastIndexOf(last) + 1), text.lastIndexOf(last)];
  // The only sign means thousands before three digits, and so does one that is there again.
  const isDecimal = last !== " " && (others ? !others.includes(last) : behind.length !== 3);
  const [whole, decimals, grouped] = isDecimal
    ? [text.slice(0, before), behind, others]
    : [text, "", signs];
  const [first = "", ...groups] = whole.split(/[,. ]/);
  const { length } = decimals;
  const fits =
    // An exact amount has six of them. With three it could be thousands again.
    (length <= 2 || length === 6 || (length < 6 && /^[,.]/.test(grouped))) &&
    new Set(grouped).size <= 1 &&
    (!grouped || /^[1-9]\d{0,2}$/.test(first)) &&
    groups.every((group) => group.length === 3) &&
    // "1.250k" can be 1,250 and 1,250,000.
    !(thousands && grouped && !decimals);
  if (!fits) refuse();
  return exactOf(`${whole.replace(/[,. ]/g, "")}.${decimals}`) * (thousands ? 1000n : 1n);
}

const signs: Record<string, string> = { "€": "EUR", $: "USD", "£": "GBP" };
const called: Record<string, string> = { ...signs, euro: "EUR", euros: "EUR", kč: "CZK" };
const known = new Set(currencies);
const currencyIn = (word: string) =>
  called[word] ?? (known.has(word.toUpperCase()) ? word.toUpperCase() : undefined);

/** A number, a word, or a sign that means something. */
const piece =
  /(\d+(?:[,. \u00a0\u2009\u202f]\d+)*)|([€$£]|\p{Alphabetic}[\p{Alphabetic}-]*)|([+/×*,])|\s+/uy;
type Word = { is: "number" | "text" | "next" | "slash" | "times"; text: string };
function wordsIn(typed: string): Word[] {
  const text = typed.trim().toLowerCase();
  const words: Word[] = [];
  piece.lastIndex = 0;
  while (piece.lastIndex < text.length) {
    const found = piece.exec(text) ?? refuse();
    const [, number, word, sign] = found;
    if (number) words.push({ is: "number", text: number });
    else if (word) {
      const is = { and: "next", plus: "next", for: "times", x: "times" } as const;
      words.push({
        is: Object.hasOwn(is, word) ? is[word as keyof typeof is] : "text",
        text: word,
      });
    } else if (sign === "," && words.at(-1)?.is !== "text") {
      // Behind a number it could belong to that.
      refuse();
    } else if (sign) {
      const is = { "+": "next", ",": "next", "/": "slash", "×": "times", "*": "times" } as const;
      words.push({ is: is[sign as keyof typeof is], text: sign });
    }
  }
  return words;
}

function readWords(typed: string): Money {
  let currency: string | undefined;
  const words = wordsIn(typed).filter(({ is, text }) => {
    const said = is === "text" ? currencyIn(text) : undefined;
    if (said && currency && said !== currency) refuse();
    currency ??= said;
    return !said;
  });
  const next = (is: Word["is"], ...texts: string[]) =>
    words[0]?.is === is && (!texts.length || texts.includes(words[0].text))
      ? words.shift()!.text
      : undefined;
  const sums: { once?: Exact; monthly?: Exact; yearly?: Exact } = {};
  let months: number | undefined;
  do {
    const digits = next("number") ?? refuse();
    const amount = numberOf(digits, !!next("text", "k"));
    const isEach = !!(next("slash") ?? next("text", "per", "a", "each"));
    // By itself an "m" can be a million.
    const to =
      (next("text", "mo", "month", "monthly", ...(isEach ? ["m"] : [])) && "monthly") ||
      (next("text", "y", "year", "yearly") && "yearly") ||
      (isEach ? refuse() : "once");
    if (to === "once") next("text", "one-off", "once", "setup", "set-up");
    sums[to] = (sums[to] ?? 0n) + amount;
    if (next("times")) {
      const count = next("number") ?? refuse();
      const isYears = !!next("text", "y", "year", "years");
      if (!isYears) next("text", "m", "month", "months");
      if (!/^\d+$/.test(count)) refuse();
      const all = Number(count) * (isYears ? 12 : 1);
      if (months !== undefined && months !== all) refuse();
      months = all;
    }
  } while (next("next"));
  if (words.length) refuse();
  const { once, yearly } = sums;
  const monthly = yearly === undefined ? sums.monthly : (sums.monthly ?? 0n) + (yearly + 6n) / 12n;
  // An amount for some months can be all of it, or what is paid in each.
  if (monthly === undefined && months !== undefined) refuse();
  if ((once ?? 0n) > most || (monthly ?? 0n) > most) refuse("too_much");
  months ??= 12;
  if (months < 1 || months > mostMonths) refuse("months");
  return {
    ...(once !== undefined && { once: textOf(once) }),
    ...(monthly !== undefined && { monthly: textOf(monthly), months }),
    ...(currency && { currency }),
  };
}

/** What somebody typed, or why it is no value. */
export function readMoney(typed: string): Money | Refused {
  try {
    return readWords(typed);
  } catch (error) {
    if (error instanceof NotRead) return error.why;
    throw error;
  }
}
/** The same for one amount by itself, as its exact text. Nothing if it is none. */
export function readAmount(typed: string): string | undefined {
  const read = readMoney(typed);
  return typeof read === "string" || read.monthly !== undefined ? undefined : read.once;
}

/** All of it together, rounded to cents only here. */
export const totalOf = ({ once = "0", monthly = "0", months = 0 }: Money) =>
  textOf(rounded(exactOf(once) + exactOf(monthly) * BigInt(months)));

/** So many percent of an amount, rounded to cents. */
export const shareOf = (amount: string, percent: number) =>
  textOf(rounded((exactOf(amount) * BigInt(percent)) / 100n));

const signOf = (currency = "") =>
  Object.keys(signs).find((sign) => signs[sign] === currency) ??
  (currency === "CZK" ? "Kč " : currency && `${currency} `);
const grouped = (text: string) => text.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ",");

/** One amount, such as `€1,250.50`. Cents show only where there are some. */
export const sayAmount = (amount: string, currency?: string) =>
  signOf(currency) + grouped(textOf(rounded(exactOf(amount))));

/** The same without its cents, for a sum of many: `€72,682`. */
export const sayWhole = (amount: string, currency?: string) =>
  signOf(currency) + grouped(String((exactOf(amount) + one / 2n) / one));

/** The same where there is no room for all of it, such as `€24.1k`. */
export function sayShort(amount: string, currency?: string) {
  const exact = exactOf(amount);
  const tenths = (unit: bigint) => (exact * 10n + (unit * one) / 2n) / (unit * one);
  // What rounds to 1,000k is a million.
  const [parts, unit] = tenths(1000n) >= 10_000n ? [tenths(1_000_000n), "m"] : [tenths(1000n), "k"];
  if (exact < 1000n * one) return sayAmount(amount, currency);
  const rest = parts % 10n;
  return `${signOf(currency)}${grouped(String(parts / 10n))}${rest ? `.${String(rest)}` : ""}${unit}`;
}

const monthsOf = (months: number) => `${String(months)} ${months === 1 ? "month" : "months"}`;
/** The whole value in words: `€600 a month for 12 months, €1,500 one-off`. */
export const sayMoney = ({ once, monthly, months = 0, currency }: Money) =>
  [
    ...(monthly === undefined
      ? []
      : [`${sayAmount(monthly, currency)} a month for ${monthsOf(months)}`]),
    ...(once === undefined ? [] : [`${sayAmount(once, currency)} one-off`]),
  ].join(", ");

/** The value as somebody would type it, with nothing rounded: `€1,500 + 600/month for 24 months`. */
export const typeMoney = ({ once, monthly, months = 0, currency }: Money) =>
  signOf(currency) +
  [
    ...(once === undefined ? [] : [grouped(once)]),
    ...(monthly === undefined ? [] : [`${grouped(monthly)}/month for ${monthsOf(months)}`]),
  ].join(" + ");
