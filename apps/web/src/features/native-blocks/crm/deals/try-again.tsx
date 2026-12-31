import { useSource } from "@/features/records/source";
import { dayLabel } from "@/lib/days";
import { useToday } from "@/lib/today";
import type { Act } from "@/sync/records/act";

/** The days of the tasks that the server made because of a loss, or moved with its day. */
function daysIn({ does, what, follows = [] }: Act): string[] {
  if (does !== "move" || (what.did !== "moved" && what.did !== "noted")) return [];
  return follows.flatMap(({ effect }) =>
    effect?.purpose === "try_again" && effect.day && !isOver.has(effect.what) ? effect.day : [],
  );
}
const isOver = new Set(["finished", "deleted"]);

/** Says after a loss that somebody hears of it again. Nothing where there is no such task. */
export const tryAgain = (act: Act) => {
  const [day, ...others] = daysIn(act);
  return day && <TryAgain {...{ day }} count={others.length + 1} />;
};
function TryAgain({ day, count }: { day: string; count: number }) {
  const today = useToday(useSource().zone);
  const tasks =
    count === 1 ? "A task to try again is" : `${count.toLocaleString("en")} tasks to try again are`;
  return `${tasks} due ${dayLabel(day, today)}`;
}
