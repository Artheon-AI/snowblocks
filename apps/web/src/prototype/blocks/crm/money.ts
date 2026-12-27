// PROTOTYPE ONLY. The value of a deal as somebody types it, "18,000", "600 a month" or
// "1,500 + 600/month for 24 months", and in words again.
import type { Money, Value } from "./model";
import { currencyIn, currencySaid, euro, isMoney } from "./schema";

const PART = /^(\d[\d,.\s]*)(k)?\s*(.*)$/i;

/** Nothing when it does not read as an amount. */
export function readMoney(text: string): Money | undefined {
  const { currency, rest: plain } = currencySaid(text);
  let said = plain.trim().toLowerCase();
  if (!said) return undefined;
  const span = /(?:\bfor|[x×*])\s*(\d{1,3})\s*(months?|m|years?|y)?\s*$/.exec(said);
  const months = span ? Number(span[1]) * (span[2]?.startsWith("y") ? 12 : 1) : 12;
  if (span) said = said.slice(0, span.index);
  const result: Money = {
    once: 0,
    monthly: 0,
    months: months || 12,
    ...(currency ? { currency } : {}),
  };
  for (const part of said.split(/\s*(?:\+|\band\b|\bplus\b)\s*/).filter(Boolean)) {
    const found = PART.exec(part.trim());
    if (!found) return undefined;
    const [, digits = "", thousand, rest = ""] = found;
    const amount = Number(digits.replace(/[,\s]/g, "")) * (thousand ? 1000 : 1);
    if (!Number.isFinite(amount)) return undefined;
    if (/^(\/|per|a|each)?\s*(m|mo|month|monthly)\b/.test(rest)) result.monthly += amount;
    else if (/^(\/|per|a|each)?\s*(y|year|yearly)\b/.test(rest)) result.monthly += amount / 12;
    else if (rest === "" || /^(one-off|once|setup|set-up)/.test(rest)) result.once += amount;
    else return undefined;
  }
  return result;
}

/** "€600 a month for 12 months, €1,500 one-off". */
export const moneyInWords = (value: Value): string => {
  if (!isMoney(value)) return "";
  const said = (amount: number) => euro(amount, currencyIn(value));
  return [
    value.monthly > 0 &&
      `${said(value.monthly)} a month for ${String(value.months)} ${value.months === 1 ? "month" : "months"}`,
    value.once > 0 && `${said(value.once)} one-off`,
  ]
    .filter(Boolean)
    .join(", ");
};
