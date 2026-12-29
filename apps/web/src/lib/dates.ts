export const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
export const date = (at: string) => new Date(at).toLocaleDateString([], { dateStyle: "medium" });
export const time = (at: string) => new Date(at).toLocaleTimeString([], { timeStyle: "short" });

/** The server erases what was in the trash for so long. */
const KEPT_DAYS = 30;
/** How long a record that was deleted then can still be brought back. */
export function daysLeft(trashedAt: string) {
  const left = Math.ceil(KEPT_DAYS - (Date.now() - Date.parse(trashedAt)) / 86_400_000);
  return left > 1 ? `${String(left)} days left` : "1 day left";
}

/** Whether there are only so few days left that somebody should see it. */
export const isAlmostErased = (trashedAt: string) =>
  (Date.now() - Date.parse(trashedAt)) / 86_400_000 > KEPT_DAYS - 4;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
/** How long ago something was, for the middle of a sentence. */
export function ago(at: string, now: number) {
  const then = new Date(at);
  const minutes = Math.floor((now - then.getTime()) / 60_000);
  if (minutes < 2) return "just now";
  if (minutes < 60) return relative.format(-minutes, "minute");
  // Someone counts the nights, and not the hours. Two of them can be 23 or 25 hours apart.
  const midnight = (day: Date) => new Date(day).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(new Date(now)) - midnight(then)) / 86_400_000);
  if (days === 0) return relative.format(-Math.floor(minutes / 60), "hour");
  return days < 7 ? relative.format(-days, "day") : date(at);
}

const nightsSince = (at: string) =>
  Math.round((midnight(new Date()) - midnight(new Date(at))) / 86_400_000);
/** "Just now", "Yesterday", "3 days ago" or "2 weeks ago", where the exact day matters less. */
export function agoOf(at: string) {
  if (Date.now() - Date.parse(at) < 60_000) return "Just now";
  const days = nightsSince(at);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 14) return `${String(days)} days ago`;
  if (days < 60) return `${String(Math.round(days / 7))} weeks ago`;
  if (days < 365) return `${String(Math.round(days / 30))} months ago`;
  return "Over a year ago";
}
/** "Friday 18 December 2026 at 14:31", for a title. */
export const fullDate = (at: string) =>
  new Date(at).toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" });
/** "14:31" */
export const clock = (at: string) =>
  new Date(at).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
/** The heading of a day in a history: "Today", "Monday 14 Dec" or "9 Nov". */
export function headOf(at: string) {
  const nights = nightsSince(at);
  if (nights === 0) return "Today";
  if (nights === 1) return "Yesterday";
  return new Date(at).toLocaleDateString("en-GB", {
    ...(nights > 1 && nights < 14 && { weekday: "long" }),
    ...{ day: "numeric", month: "short" },
    ...(nights > 270 && { year: "numeric" }),
  });
}

const midnight = (at: Date) => new Date(at).setHours(0, 0, 0, 0);
/** "Today", "Monday 14 December" or "9 November 2026", for whoever looks. */
export function dayOf(at: Date) {
  const nights = Math.round((midnight(new Date()) - midnight(at)) / 86_400_000);
  if (nights === 0) return "Today";
  if (nights === 1) return "Yesterday";
  const form = { day: "numeric", month: "long" } as const;
  if (nights > 0 && nights < 7) return at.toLocaleDateString("en-GB", { weekday: "long", ...form });
  return at.toLocaleDateString("en-GB", { ...form, year: "numeric" });
}
/** "today at 14:31" or "on Monday 14 December at 14:31", for the middle of a sentence. */
export function whenOf(at: string) {
  const day = dayOf(new Date(at));
  const isNear = day === "Today" || day === "Yesterday";
  return `${isNear ? day.toLowerCase() : `on ${day}`} at ${time(at)}`;
}
