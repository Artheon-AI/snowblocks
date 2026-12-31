import { useSyncExternalStore } from "react";

import { todayIn, type Day } from "./days";

/** So often a page looks whether a day is over. A timer until midnight would sleep with the machine. */
const OFTEN = 15_000;
const watching = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;

function watch(changed: () => void) {
  watching.add(changed);
  timer ??= setInterval(() => watching.forEach((tell) => tell()), OFTEN);
  return () => {
    watching.delete(changed);
    if (watching.size) return;
    clearInterval(timer);
    timer = undefined;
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
/** What the clock makes of a moment, such as "Just now". What shows it is drawn again once that differs. */
export const useClock = (says: () => string) => useSyncExternalStore(watch, says);
