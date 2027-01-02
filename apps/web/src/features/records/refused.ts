import { readMoney, sayAmount, type Money, type Refused } from "@/lib/amounts";
import { small } from "./changes";
import { ownType } from "@/sync/records/reading";
import type { FieldType, Problem } from "@/sync/records/types";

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
/** Why a change stays away that adds or takes back an option of a list that comes with the workspace. */
export const onlyAdmins = "Only the Owner and Admins can change which options there are here.";
export const forAdmins =
  "Nothing was taken back. Only the Owner and Admins can change the options that this is about.";
/** The team took the option away that somebody chose. */
export const removed = (label: string) =>
  `This ${label === "Lost because" ? "reason" : small(label)} was removed. Choose another one.`;
/** Why an option was not added with the value that somebody typed. */
export function whyNoOption(problem: Problem | undefined) {
  switch (problem) {
    case "options_for_admins":
      return onlyAdmins;
    case "option_limit":
      return "There are as many of these as there can be. Somebody has to remove one first.";
    case "option_name_taken":
      return "There are several with this name. Choose one from the list.";
    case "invalid_name":
      return "A name has 1 to 60 letters.";
    default:
      return undefined;
  }
}
/** What is wrong with a value that the server refused. */
export function invalid(is: FieldType, text = "") {
  switch (is.type) {
    case "text":
      return `This does not fit. ${is.longest.toLocaleString("en")} characters are the most.`;
    case "number":
      if (ownType(is) === "rating") return "Choose 1 to 5 stars.";
      return is.whole ? "This is not a whole number." : "This is not a number.";
    case "money": {
      const read = readMoney(text);
      const isMonthly = typeof read !== "string" && read.monthly !== undefined;
      // A field that the team added has one amount, and nothing that is paid each month.
      if (ownType(is) && isMonthly) return "Write one amount, such as 7,200.";
      return refusedMoney(is.currencies, read);
    }
    case "yes_no":
      return "Write yes or no.";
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
