import {
  dayIn,
  dayLabel,
  daysBetween,
  daysSince,
  monthName,
  shortDay,
  todayIn,
  wholeDay,
  type Day,
} from "./days";

/** What people say of a moment in the time zone of their workspace. */
const clocks = new Map<string, Intl.DateTimeFormat>();
/** "14:31" */
export function clockIn(at: string, timeZone: string) {
  const known = clocks.get(timeZone);
  const clock =
    known ?? new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" });
  if (!known) clocks.set(timeZone, clock);
  return clock.format(new Date(at));
}
/** How long ago it was, behind the name of whoever did it: "today", "3 days ago" or "2 weeks ago". */
export function agoIn(at: string, zone: string) {
  const days = daysSince(at, zone);
  if (days === 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 14) return `${String(days)} days ago`;
  if (days < 60) return `${String(Math.round(days / 7))} weeks ago`;
  if (days < 365) return `${String(Math.round(days / 30))} months ago`;
  return "over a year ago";
}
/** At the end of a line: "Just now", "08:20" today, and the day before that. */
export function whenIn(at: string, zone: string) {
  if (Date.now() - Date.parse(at) < 60_000) return "Just now";
  const [day, today] = [dayIn(new Date(at), zone), todayIn(zone)];
  return day >= today ? clockIn(at, zone) : dayLabel(day, today);
}
/** Under which heading a moment stands in a long list, the newest first. */
export function periodIn(at: string, zone: string, today: Day) {
  const day = dayIn(new Date(at), zone);
  const days = daysBetween(day, today);
  if (days < 1) return "Today";
  if (days < 2) return "Yesterday";
  if (days < 7) return "This week";
  if (days < 14) return "Last week";
  return day.slice(0, 4) === today.slice(0, 4) ? monthName(day).slice(0, -5) : monthName(day);
}
/** Under such a heading: "08:20" today and yesterday, and the day of anything before that. */
export function timeIn(at: string, zone: string, today: Day) {
  const day = dayIn(new Date(at), zone);
  return daysBetween(day, today) < 2 ? clockIn(at, zone) : shortDay(day, today);
}
/** "Wednesday 16 December 2026, 08:20" */
export const wholeMoment = (at: string, zone: string) =>
  `${wholeDay(dayIn(new Date(at), zone))}, ${clockIn(at, zone)}`;
