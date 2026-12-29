// PROTOTYPE ONLY. The CRM's clock. "Today" is Wednesday 16 December 2026, as in Booking, so every
// date in the seed keeps its meaning. Dates are "2026-12-16" or, with a time, "2026-12-16T12:10".

export const TODAY = "2026-12-16";
/** Everything done in the prototype happens at this minute. */
export const NOW = "2026-12-16T12:10";

const DAY = 86_400_000;
const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const utc = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const isoOf = (time: number) => new Date(time).toISOString().slice(0, 10);

export const addDays = (iso: string, days: number): string => isoOf(utc(iso) + days * DAY);
/** The same day some months on, or the last one of a shorter month. */
export function addMonths(iso: string, months: number): string {
  const [year = 2026, month = 1, day = 1] = iso.slice(0, 10).split("-").map(Number);
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate();
  return isoOf(Date.UTC(year, month - 1 + months, Math.min(day, last)));
}
/** A day counted from today. `at(-3, "09:15")` is three days ago at 09:15. */
export const at = (days: number, time?: string): string =>
  `${addDays(TODAY, days)}${time ? `T${time}` : ""}`;
/** Whole days from today: negative is past. */
export const daysTo = (iso: string): number => Math.round((utc(iso) - utc(TODAY)) / DAY);
export const daysSince = (iso: string): number => -daysTo(iso);
export const timeOf = (iso: string): string | undefined => iso.slice(11, 16) || undefined;
export const weekdayOf = (iso: string): string => WEEKDAYS[new Date(utc(iso)).getUTCDay()] ?? "";
export const monthOf = (iso: string): string => MONTHS[Number(iso.slice(5, 7)) - 1] ?? "";
const dayNumber = (iso: string) => String(Number(iso.slice(8, 10)));

/** The date itself: 20 Jan, with the year when it is far away. */
export const shortDate = (iso: string): string => {
  const text = `${dayNumber(iso)} ${monthOf(iso).slice(0, 3)}`;
  return Math.abs(daysTo(iso)) > 270 ? `${text} ${iso.slice(0, 4)}` : text;
};

/** A day as somebody says it: Today, Friday, 20 Jan. */
export function dayLabel(iso: string): string {
  const days = daysTo(iso);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  if (days > 1 && days < 7) return weekdayOf(iso);
  return shortDate(iso);
}

/** The whole date, for a title or a reader that needs it: Friday 18 December 2026. */
export const fullDate = (iso: string): string =>
  `${weekdayOf(iso)} ${dayNumber(iso)} ${monthOf(iso)} ${iso.slice(0, 4)}${timeOf(iso) ? `, ${timeOf(iso) ?? ""}` : ""}`;

/** How long ago, for last contact. Future dates read as days. */
export function agoLabel(iso: string): string {
  const days = daysSince(iso);
  if (days <= 1) return dayLabel(iso);
  if (days < 14) return `${String(days)} days ago`;
  if (days < 60) return `${String(Math.round(days / 7))} weeks ago`;
  if (days < 365) return `${String(Math.round(days / 30))} months ago`;
  return "Over a year ago";
}

/** The end of a row in the timeline: a time today, otherwise the day. */
export function whenLabel(iso: string): string {
  if (iso.startsWith(NOW)) return "Just now";
  const time = timeOf(iso);
  if (daysTo(iso) === 0) return time ?? "Today";
  return dayLabel(iso);
}

export const dayAndTime = (iso: string): string =>
  timeOf(iso) ? `${dayLabel(iso)} ${timeOf(iso) ?? ""}` : dayLabel(iso);

/** The heading an entry of a timeline stands under. */
export function periodOf(iso: string): string {
  const days = daysSince(iso);
  if (days < 0) return "Coming up";
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "This week";
  if (days < 14) return "Last week";
  return iso.slice(0, 4) === TODAY.slice(0, 4)
    ? monthOf(iso)
    : `${monthOf(iso)} ${iso.slice(0, 4)}`;
}

// ---------------------------------------------------------------- reading a date somebody typed

const SMALL: Record<string, number> = Object.fromEntries(
  ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"].map(
    (name, index) => [name, index + 1] as const,
  ),
);
SMALL.a = 1;
SMALL.an = 1;

/** "Friday", "in 3 days", "next week", "20 Jan", "Jan 20", "20.1.", "2027-01-20". */
export function readDate(text: string): string | undefined {
  const said = text
    .trim()
    .toLowerCase()
    .replace(/[.,!]+$/, "")
    .replace(/^(by|on|due|until)\s+/, "");
  if (!said) return undefined;
  if (said === "today") return TODAY;
  if (said === "tomorrow" || said === "tmr") return at(1);
  if (said === "yesterday") return at(-1);
  if (said === "this week" || /^end of (the |this )?week$/.test(said)) return nextWeekday(5, false);
  if (/^end of (the |this )?month$/.test(said))
    return isoOf(Date.UTC(Number(TODAY.slice(0, 4)), Number(TODAY.slice(5, 7)), 0));
  const inNext = /^([a-z]{3,9}) next week$/.exec(said);
  if (inNext) {
    const day = WEEKDAYS.findIndex((name) => name.toLowerCase().startsWith(inNext[1] ?? "?"));
    if (day !== -1) return addDays(nextWeekday(1, false), (day + 6) % 7);
  }
  if (said === "next week") return nextWeekday(1, true);
  if (said === "next month") return `${isoOf(Date.UTC(2027, 0, 4))}`;
  const inSome = /^in (\w+) (day|week|month)s?$/.exec(said);
  if (inSome) {
    const count = SMALL[inSome[1] ?? ""] ?? Number(inSome[1]);
    if (!Number.isFinite(count)) return undefined;
    return at(count * (inSome[2] === "day" ? 1 : inSome[2] === "week" ? 7 : 30));
  }
  const nextDay = /^(next )?([a-z]{3,9})$/.exec(said);
  if (nextDay) {
    const day = WEEKDAYS.findIndex((name) => name.toLowerCase().startsWith(nextDay[2] ?? "?"));
    if (day !== -1) return nextWeekday(day, nextDay[1] !== undefined);
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(said);
  if (iso) return said;
  const dotted = /^(\d{1,2})[./](\d{1,2})(?:[./](\d{4})?)?$/.exec(said);
  if (dotted) return build(Number(dotted[1]), Number(dotted[2]), dotted[3]);
  const dayFirst = /^(\d{1,2})(?:st|nd|rd|th)? ([a-z]{3,9})(?: (\d{4}))?$/.exec(said);
  if (dayFirst) return build(Number(dayFirst[1]), monthFrom(dayFirst[2]), dayFirst[3]);
  const monthFirst = /^([a-z]{3,9}) (\d{1,2})(?:st|nd|rd|th)?(?: (\d{4}))?$/.exec(said);
  if (monthFirst) return build(Number(monthFirst[2]), monthFrom(monthFirst[1]), monthFirst[3]);
  return undefined;
}

const monthFrom = (name = "?") =>
  MONTHS.findIndex((month) => month.toLowerCase().startsWith(name)) + 1;

function nextWeekday(day: number, weekLater: boolean): string {
  const now = new Date(utc(TODAY)).getUTCDay();
  const ahead = (day - now + 7) % 7 || 7;
  // "Next Friday" on a Wednesday is the one after this Friday. "Next Monday" is simply Monday.
  return at(weekLater && day > now ? ahead + 7 : ahead);
}

function build(day: number, month: number, year?: string): string | undefined {
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;
  const make = (inYear: number) => isoOf(Date.UTC(inYear, month - 1, day));
  if (year) return make(Number(year));
  const thisYear = make(Number(TODAY.slice(0, 4)));
  return daysTo(thisYear) < -30 ? make(Number(TODAY.slice(0, 4)) + 1) : thisYear;
}
