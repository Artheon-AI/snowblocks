import { dayFor, monthName } from "@/lib/days";
import { fold } from "@/lib/fold";
import type { FieldType } from "@/sync/records/types";

const months = "jan feb mar apr may jun jul aug sep oct nov dec";
/** "28 dec 2026", in whichever month names the browser has. */
const written = (day: string) =>
  `${String(Number(day.slice(8)))} ${monthName(day).slice(0, 3)} ${day.slice(0, 4)}`.toLowerCase();

/**
 * Whether a cell says what somebody looks for in the table. The server counts these cells in the
 * same way, see `says` in `query.rs`, and here they get their colour.
 */
export function saysSo(is: FieldType, text: string, words: string, look: string): boolean {
  const sought = fold(look.trim());
  if (!sought || !text) return false;
  switch (is.type) {
    case "phone": {
      const digits = /\p{L}/u.test(sought) ? "" : sought.replace(/\D/g, "").replace(/^00/, "");
      return !!digits && text.replace(/\D/g, "").includes(digits);
    }
    case "number":
      return text.includes(sought.replaceAll(",", ""));
    case "date":
    case "moment": {
      const isPart = (part: string) => /^\d+$/.test(part) || months.includes(part);
      if (!sought.split(/\s+/).every(isPart)) return false;
      return written(is.type === "date" ? text : dayFor(new Date(text))).includes(sought);
    }
    case "choice":
    case "person":
    case "link":
      return fold(words).includes(sought);
    default:
      return fold(text).includes(sought);
  }
}
