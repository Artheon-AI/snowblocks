import { addDays, periodDays, readDay, shortDay, type Day } from "@/lib/days";
import { liesAhead, type Filter, type Operator } from "./condition";

/** A question about days as a list offers it, such as "In the next 30 days". */
export type Line = Pick<Filter, "is" | "value"> & { name: string; orEmpty?: boolean };

export const daysOf = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
const upper = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const during = (period: string): Line => ({ is: "during", value: period, name: upper(period) });
const next = (value: number): Line => ({
  ...{ is: "in_next", value },
  name: `In the next ${daysOf(value)}`,
});
const last = (value: number): Line => ({
  ...{ is: "in_last", value },
  name: `In the last ${daysOf(value)}`,
});
const ago = (value: number): Line => ({
  ...{ is: "more_than_ago", value },
  name: `More than ${daysOf(value)} ago`,
});
const away = (value: number): Line => ({
  ...{ is: "more_than_away", value },
  name: `More than ${daysOf(value)} away`,
});
const before = (value: Day, now: Day): Line => ({
  ...{ is: "before", value },
  name: `Before ${shortDay(value, now)}`,
});
const after = (value: Day, now: Day): Line => ({
  ...{ is: "after", value },
  name: `After ${shortDay(value, now)}`,
});

const present = ["today", "this week", "this month", "this quarter", "this year"];
const ahead = ["tomorrow", "next week", "next month", "next quarter"];
const back = ["last week", "last month", "last quarter", "last year"];
/** Every stretch of time that has a name. */
export const periods = [...present, ...ahead, "next year", ...back];
/** Days that people name most often. */
export const usualDays = {
  present: present.map(during),
  ahead: { beside: ahead.map(during), counted: [next(30)] },
  back: { beside: back.map(during), counted: [last(30), ago(30)] },
};
/** So many days are usual. */
export const usualCounts = [7, 14, 30, 60, 90];

const small: Record<string, number> = { a: 1, one: 1, two: 2, three: 3, four: 4, six: 6 };
const units = { day: 1, week: 7, month: 30, year: 365 };

/**
 * What somebody typed about days, as everything that it can mean: "next q", "45", "30 days ago",
 * "before 20 jan", "empty". The likeliest stands first.
 */
export function readDays(operators: Operator[], text: string, now: Day): Line[] {
  const isAhead = liesAhead(operators);
  const orEmpty = /\s+or (is )?empty$/i;
  const said = text
    .trim()
    .toLowerCase()
    .replace(orEmpty, "")
    .replace(/^is\s+/, "")
    .replace(/\s+/g, " ")
    // The server knows only the whole word.
    .replace(/\btmr$/, "tomorrow");
  if (!said) return [];
  // "In the" is on its way to so many days.
  const usual = (isAhead ? [next(30), last(30), ago(30)] : [ago(30), last(30)]).filter(
    ({ name }) => said.length > 1 && name.toLowerCase().startsWith(said),
  );
  const lines = usual.length
    ? usual
    : [...named(isAhead, said), ...counted(isAhead, said), ...aroundDay(isAhead, said, now)];
  if (orEmpty.test(text.trim())) {
    return lines.map((line) => ({ ...line, name: `${line.name} or empty`, orEmpty: true }));
  }
  if ("empty".startsWith(said) || /^(no|not set|no date|none|never)$/.test(said))
    lines.push({ is: "empty", value: "", name: "Empty" });
  if ((said.length > 1 && "filled in".startsWith(said)) || /^(not empty|any)$/.test(said))
    lines.push({ is: "filled", value: "", name: "Filled in" });
  return lines;
}

/** A period by the beginnings of its words, in any order: "next q", "quarter". */
function named(isAhead: boolean, said: string) {
  return periods
    .filter((name) => isAhead || present.includes(name) || back.includes(name))
    .filter((name) =>
      said.split(" ").every((word) => name.split(" ").some((part) => part.startsWith(word))),
    )
    .map(during);
}

/** So many days, weeks, months or years, with or without where they count from. */
function counted(isAhead: boolean, said: string): Line[] {
  const found =
    /^([a-z ]*?)\s*\b(\d{1,4}|a|one|two|three|four|six)(?:\s*([a-z]+))?( [a-z ]+)?$/.exec(said);
  if (!found) return [];
  const [, lead = "", amount = "", word = "", rest = ""] = found;
  const unit = Object.entries(units).find(
    ([name]) => word && name.startsWith(word.replace(/(.)s$/, "$1")),
  );
  const isNumber = /^\d/.test(amount);
  // "20 j" is on its way to a day of January, and "a" alone counts nothing.
  if (!unit && (word || !isNumber)) return [];
  const count = (isNumber ? Number(amount) : small[amount]!) * (unit?.[1] ?? 1);
  if (!count || count > 36_500) return [];
  const tail = rest.trim();
  if (/\b(away|ahead|from now)$/.test(tail)) return isAhead ? [away(count)] : [];
  if (tail && !"ago".startsWith(tail)) return [];
  if (tail || /\b(more|over|older|no|not|without|before|for)\b/.test(lead)) return [ago(count)];
  if (/\b(last|past)\b/.test(lead)) return [last(count)];
  if (/\b(next|in|within)\b/.test(lead)) return isAhead ? [next(count)] : [];
  if (lead) return [];
  return isAhead ? [next(count), last(count), ago(count)] : [ago(count), last(count)];
}

/** Before or after a day, or the edge of a period: "before 20 jan", "after next month". */
function aroundDay(isAhead: boolean, said: string, now: Day): Line[] {
  const [, lead, day] = /^(?:(before|after|since|until|by|on)\s+)?(.*)$/.exec(said)!;
  const isSide = !!lead && lead !== "on";
  // "Next w" is a period on its way, and "in 45 days" a stretch, not the day at its end.
  if (!isSide && (periods.some((name) => name.startsWith(day!)) || /^in\b/.test(day!))) return [];
  const one = readDay(day!, now, !isAhead);
  const [first, end] = isSide && periods.includes(day!) ? periodDays(day!, now) : [one, one];
  if (!first || !end) return [];
  // These name a day that counts too, and a filter leaves its day out.
  if (lead === "since") return [after(addDays(first, -1), now)];
  if (lead === "until" || lead === "by")
    // "Until next month" is said for its end and for its beginning.
    return [before(addDays(end, 1), now), ...(first === end ? [] : [before(first, now)])];
  if (lead === "before") return [before(first, now)];
  return isSide ? [after(end, now)] : [before(first, now), after(end, now)];
}
