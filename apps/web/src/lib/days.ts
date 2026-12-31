/** A day as "2026-12-28", whatever the time zone is. */
export type Day = string;
/** The days from which somebody can choose, both ends among them. */
export type Days = { first?: Day; last?: Day };
export const isWithin = (day: Day, { first = "", last = "~" }: Days) => day >= first && day <= last;

const LONG = 86_400_000;
const months = [
  ...["January", "February", "March", "April", "May", "June", "July"],
  ...["August", "September", "October", "November", "December"],
];
const weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const timeOf = (day: Day) => Date.parse(`${day}T00:00:00Z`);
const dayAt = (time: number): Day => new Date(time).toISOString().slice(0, 10);
const made = (year: number, month: number, day: number) => dayAt(Date.UTC(year, month - 1, day));

/** The first and the last day of today, tomorrow, or this, last or next week, month, quarter or year. */
export function periodDays(period: string, now: Day): [first: Day, last: Day] {
  if (period === "today") return [now, now];
  if (period === "tomorrow") return [addDays(now, 1), addDays(now, 1)];
  const [which, unit] = period.split(" ") as [string, string];
  const by = which === "last" ? -1 : which === "next" ? 1 : 0;
  if (unit === "week") {
    const monday = addDays(now, by * 7 - placeInWeek(now));
    return [monday, addDays(monday, 6)];
  }
  const long = unit === "month" ? 1 : unit === "quarter" ? 3 : 12;
  const first = monthFrom(now, by * long - ((Number(now.slice(5, 7)) - 1) % long));
  return [first, addDays(monthFrom(first, long), -1)];
}

/** The day that it is at this moment for whoever looks. */
export function dayFor(at: Date): Day {
  const two = (part: number) => String(part).padStart(2, "0");
  return `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}
export const today = () => dayFor(new Date());
/** The day that it is there. */
export const todayIn = (timeZone: string): Day => dayIn(new Date(), timeZone);
/** The day that it was there at this moment. */
export function dayIn(at: Date, timeZone: string): Day {
  const known = clocks.get(timeZone);
  const clock = known ?? new Intl.DateTimeFormat("en-CA", { timeZone, dateStyle: "short" });
  if (!known) clocks.set(timeZone, clock);
  return clock.format(at);
}
/** To make one takes longer than all that it says for a board, where each card asks for the day. */
const clocks = new Map<string, Intl.DateTimeFormat>();
/** How many days lie between two days. */
export const daysBetween = (first: Day, last: Day) => (timeOf(last) - timeOf(first)) / LONG;
/** How many days ago this moment was there. They change at midnight. */
export const daysSince = (moment: string, timeZone: string) =>
  Math.max(0, daysBetween(dayIn(new Date(moment), timeZone), todayIn(timeZone)));
export const isDay = (text: string) => {
  const time = /^\d{4}-\d\d-\d\d$/.test(text) ? timeOf(text) : NaN;
  return !isNaN(time) && dayAt(time) === text;
};
export const addDays = (day: Day, by: number) => dayAt(timeOf(day) + by * LONG);
/** The first day of another month. */
export function monthFrom(day: Day, by: number) {
  const [year, month] = day.split("-").map(Number) as [number, number];
  return made(year, month + by, 1);
}
/** From 0 for Monday. */
export const placeInWeek = (day: Day) => (new Date(timeOf(day)).getUTCDay() + 6) % 7;
export const monthName = (day: Day) => `${months[Number(day.slice(5, 7)) - 1]!} ${day.slice(0, 4)}`;

/** "Friday 18 December 2026" */
export const wholeDay = (day: Day) =>
  `${weekdays[new Date(timeOf(day)).getUTCDay()]!} ${String(Number(day.slice(8)))} ${monthName(day)}`;
/** As somebody says it: "Today", "Friday", "20 Jan", or with its year when that is far away. */
export function dayLabel(day: Day, now = today()) {
  const ahead = Math.round((timeOf(day) - timeOf(now)) / LONG);
  if (ahead === 0) return "Today";
  if (ahead === 1) return "Tomorrow";
  if (ahead === -1) return "Yesterday";
  if (ahead > 1 && ahead < 7) return weekdays[new Date(timeOf(day)).getUTCDay()]!;
  return shortDay(day, now);
}
const near = ["Today", "Tomorrow", "Yesterday"];
/** The same within a sentence, such as "closes tomorrow". */
export function dayInside(day: Day, now = today()) {
  const said = dayLabel(day, now);
  return near.includes(said) ? said.toLowerCase() : said;
}
/** The day itself, also when it is near: "20 Jan", or with its year when that is far away. */
export function shortDay(day: Day, now = today()) {
  const text = `${String(Number(day.slice(8)))} ${monthName(day).slice(0, 3)}`;
  return Math.abs(timeOf(day) - timeOf(now)) > 270 * LONG ? `${text} ${day.slice(0, 4)}` : text;
}

const small: Record<string, number> = { a: 1, an: 1 };
["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].forEach(
  (word, at) => (small[word] = at + 1),
);
const placeOf = (names: string[], said: string) =>
  names.findIndex((name) => name.toLowerCase().startsWith(said));

/**
 * Reads "Friday", "in 3 days", "next week", "20 Jan", "Jan 20", "20.1." and "2027-01-20". Where no
 * day lies ahead, such as when something was created, a day without its year is the last one.
 */
export function readDay(text: string, now = today(), isPast = false): Day | undefined {
  const said = text
    .trim()
    .toLowerCase()
    .replace(/[.,!]+$/, "")
    .replace(/^(by|on|due|until)\s+/, "");
  const [thisYear, thisMonth] = now.split("-").map(Number) as [number, number];
  const at = (days: number) => addDays(now, days);
  /**
   * The next one of these. "Next Friday" on a Wednesday is the one after this Friday, as that is
   * still in this week. A week begins on Monday.
   */
  function nextWeekday(day: number, isLater: boolean) {
    const [place, own] = [(day + 6) % 7, placeInWeek(now)];
    const ahead = (place - own + 7) % 7 || 7;
    return at(isLater && place > own ? ahead + 7 : ahead);
  }
  function build(day: number, month: number, year?: string) {
    if (month < 1 || month > 12 || day < 1) return undefined;
    const isThere = (found: Day) => (Number(found.slice(8)) === day ? found : undefined);
    if (year) return isThere(made(Number(year), month, day));
    // Whoever leaves the year out in December means the January that comes.
    const near = made(thisYear, month, day);
    if (isPast) return isThere(near > now ? made(thisYear - 1, month, day) : near);
    return isThere(near < at(-30) ? made(thisYear + 1, month, day) : near);
  }
  if (!said) return undefined;
  if (said === "today") return now;
  if (said === "tomorrow" || said === "tmr") return at(1);
  if (said === "yesterday") return at(-1);
  if (said === "this week" || /^(the )?end of (the |this )?week$/.test(said))
    return nextWeekday(5, false);
  if (/^(the )?end of (the |this )?month$/.test(said))
    return addDays(made(thisYear, thisMonth + 1, 1), -1);
  if (said === "next week") return nextWeekday(1, false);
  if (said === "next month") return made(thisYear, thisMonth + 1, 1);
  const inNext = /^([a-z]{3,9}) next week$/.exec(said);
  if (inNext) {
    const place = placeOf(weekdays, inNext[1]!);
    if (place >= 0) return addDays(nextWeekday(1, false), (place + 6) % 7);
  }
  const inSome = /^in (\w+) (day|week|month)s?$/.exec(said);
  if (inSome) {
    const count = small[inSome[1]!] ?? Number(inSome[1]);
    const long = { day: 1, week: 7, month: 30 }[inSome[2] as "day" | "week" | "month"];
    return Number.isInteger(count) && count < 10_000 ? at(count * long) : undefined;
  }
  const inWeek = /^(next )?([a-z]{3,9})$/.exec(said);
  if (inWeek) {
    const place = placeOf(weekdays, inWeek[2]!);
    if (place >= 0 && isPast && !inWeek[1])
      return at(-((placeInWeek(now) - ((place + 6) % 7) + 7) % 7 || 7));
    if (place >= 0) return nextWeekday(place, !!inWeek[1]);
  }
  const inThis = /^this ([a-z]{3,6}day)$/.exec(said);
  if (inThis) {
    const place = weekdays.findIndex((name) => name.toLowerCase() === inThis[1]);
    const ahead = ((place + 6) % 7) - placeInWeek(now);
    // Nobody plans for one that is over, or looks back at one that is still to come.
    return place < 0 || (isPast ? ahead > 0 : ahead < 0) ? undefined : at(ahead);
  }
  if (isDay(said)) return said;
  const dotted = /^(\d{1,2})[./]\s?(\d{1,2})(?:[./]\s?(\d{4})?)?$/.exec(said);
  if (dotted) return build(Number(dotted[1]), Number(dotted[2]), dotted[3]);
  const named = (day?: string, month?: string, year?: string) =>
    build(Number(day), placeOf(months, month!) + 1, year);
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th|\.)? ([a-z]{3,9})(?: (\d{4}))?$/.exec(said);
  if (dayFirst) return named(dayFirst[1], dayFirst[2], dayFirst[3]);
  const monthFirst = /^([a-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?,?(?: (\d{4}))?$/.exec(said);
  if (monthFirst) return named(monthFirst[2], monthFirst[1], monthFirst[3]);
  return undefined;
}
