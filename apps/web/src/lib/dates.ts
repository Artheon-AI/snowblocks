export const day = (at: string) =>
  new Date(at).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
export const date = (at: string) => new Date(at).toLocaleDateString([], { dateStyle: "medium" });
export const time = (at: string) => new Date(at).toLocaleTimeString([], { timeStyle: "short" });

/** The server erases what was in the trash for so long. */
const KEPT_DAYS = 30;
/** How long a record that was deleted then can still be brought back. */
export function daysLeft(trashedAt: string) {
  const left = Math.ceil(KEPT_DAYS - (Date.now() - Date.parse(trashedAt)) / 86_400_000);
  return left > 1 ? `${String(left)} days left` : "Less than a day left";
}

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
