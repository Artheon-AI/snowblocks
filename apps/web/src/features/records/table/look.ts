import { readMoney, totalOf } from "@/lib/amounts";
import { bareAddress } from "@/lib/links";
import { dayFor, dayLabel, isDay, today, type Day } from "@/lib/days";
import { fold } from "@/lib/fold";
import type { FieldType } from "@/sync/records/types";

const digitsIn = (text: string) => text.replace(/\D/g, "").replace(/^00/, "");

/**
 * Whether a cell says what somebody looks for in the table. The server counts these cells in the
 * same way, see `says` in `query/search.rs`, and here they get their colour.
 */
export function saysSo(
  is: FieldType,
  text: string,
  /** What an option, a person or another record is called, or how many days it is. */
  name: string,
  look: string,
  /** Which day it is in the workspace. A date is one of its days, and a moment one of whoever looks. */
  now: Day,
): boolean {
  const sought = fold(look.trim());
  if (!sought || !text) return false;
  switch (is.type) {
    case "yes_no":
      return false;
    case "phone": {
      const digits = /\p{L}/u.test(sought) ? "" : digitsIn(sought);
      return !!digits && digitsIn(text).includes(digits);
    }
    case "number":
    case "days": {
      const number = sought.replaceAll(",", "");
      return !!number && (is.type === "days" ? name : text).includes(number);
    }
    case "money": {
      const amount = sought.replace(/[, €$£]/g, "");
      const read = readMoney(text);
      return !!amount && typeof read !== "string" && totalOf(read).includes(amount);
    }
    case "date":
    case "moment": {
      const [day, on] = is.type === "date" ? [text, now] : [dayFor(new Date(text)), today()];
      return isDay(day) && dayLabel(day, on).toLowerCase().includes(sought);
    }
    case "choice":
    case "person":
    case "link":
      return fold(name).includes(sought);
    case "website":
    case "profile":
      return fold(bareAddress(text)).includes(sought);
    default:
      return fold(text).includes(sought);
  }
}
