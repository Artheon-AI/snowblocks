import { readMoney, sayAmount, type Money, type Refused } from "@/lib/amounts";
import type { FieldType } from "@/sync/records/types";

/** What is wrong with an amount that somebody typed, by what was read of it. */
export function refusedMoney(currencies: string[], read: Money | Refused) {
  if (read === "too_much") return `${sayAmount("999999999999.99", currencies[0])} is the most.`;
  if (read === "months") return "It can be for 1 to 240 months.";
  if (typeof read !== "string" && read.currency && !currencies.includes(read.currency))
    return `This workspace has amounts in ${new Intl.ListFormat("en-GB").format(currencies)}.`;
  return "Not an amount.";
}
/** Somebody became a Viewer while they were being chosen for something to do. */
export const onlyReads = "A Viewer cannot be given this. Choose somebody who can edit.";
/** What is wrong with a value that the server refused. */
export function invalid(is: FieldType, text = "") {
  switch (is.type) {
    case "text":
      return `This does not fit. ${is.longest.toLocaleString("en")} characters are the most.`;
    case "number":
      return is.whole ? "This is not a whole number." : "This is not a number.";
    case "money":
      return refusedMoney(is.currencies, readMoney(text));
    case "date":
      return "This is not a day.";
    case "email":
      return "This is not an email address.";
    case "phone":
      return "This is not a phone number.";
    case "domain":
      return "This is not the domain of one company.";
    case "website":
      return "This is not a web address.";
    case "profile":
      return "This is not the address of a LinkedIn profile.";
    default:
      return "This cannot be saved. Choose another one.";
  }
}
