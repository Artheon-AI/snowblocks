import { useSyncExternalStore } from "react";

import { dayIn, today, todayIn, type Day } from "./days";

/** So often a page looks whether a day is over. A timer until midnight would sleep with the machine. */
const OFTEN = 15_000;
/** Then somebody sees the page again, perhaps after a night in which no timer ran. */
const again = [
  ...(["focus", "pageshow", "online"] as const).map((name) => [window, name] as const),
  [document, "visibilitychange"] as const,
];
const watching = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const look = () => watching.forEach((tell) => tell());

function watch(changed: () => void) {
  watching.add(changed);
  if (timer === undefined) {
    timer = setInterval(look, OFTEN);
    again.forEach(([on, name]) => on.addEventListener(name, look));
  }
  return () => {
    watching.delete(changed);
    if (watching.size) return;
    clearInterval(timer);
    timer = undefined;
    again.forEach(([on, name]) => on.removeEventListener(name, look));
  };
}

/** Working out the day is slow for hundreds of cells, so each zone does it once in a while. */
const known = new Map<string, { until: number; day: Day }>();
function dayNow(zone: string) {
  const [now, last] = [Date.now(), known.get(zone)];
  if (last && now < last.until && now >= last.until - 1000) return last.day;
  const day = todayIn(zone);
  known.set(zone, { until: now + 1000, day });
  return day;
}

/** Which day it is there. What shows it is drawn again once that day is over. */
export const useToday = (zone: string): Day => useSyncExternalStore(watch, () => dayNow(zone));
/** The same for whoever looks, wherever they are. Only for moments, which are shown in their time. */
export const useTodayHere = (): Day => useSyncExternalStore(watch, today);
/** What the clock makes of a moment, such as "Just now". What shows it is drawn again once that differs. */
export const useClock = (says: () => string) => useSyncExternalStore(watch, says);

/**
 * Whether the day there began at most so long ago. It asks which day it was then, because a day can
 * begin at one o'clock and have 23 or 25 hours.
 */
export const hasJustBegun = (zone: string, ms: number) =>
  dayIn(new Date(Date.now() - ms), zone) !== todayIn(zone);
