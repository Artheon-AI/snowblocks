import { useSource } from "@/features/records/source";
import { dayIn, dayLabel, wholeDay } from "@/lib/days";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { DayPicker } from "./day-picker";

type Days = {
  due: string | null | undefined;
  /** When somebody finished it. Then its line says that day. */
  finished: string | null | undefined;
};

/** What is said of the day of a task to whoever hears it, such as "Due Friday 18 December 2026". */
export const dueIn = (due: Days["due"]) => (due ? `Due ${wholeDay(due)}` : "No date");

/** The day of a task in a word or two. One that is over is red. */
export function DayOf({ due, finished }: Days) {
  const { zone } = useSource();
  const today = useToday(zone);
  if (finished)
    return <span className="text-text-3">{dayLabel(dayIn(new Date(finished), zone), today)}</span>;
  if (!due) return <span className="text-text-3">No date</span>;
  return (
    <span
      className={cn(
        "shrink-0 whitespace-nowrap tabular-nums",
        due < today ? "text-destructive" : due === today ? "text-foreground" : "text-text-2",
      )}
    >
      {dayLabel(due, today)}
    </span>
  );
}
/**
 * The same in its place at the end of a line, where a press changes it. The tooltip has the whole
 * day.
 */
export function TaskDay({
  id,
  due,
  finished,
  align = "end",
}: Days & {
  /** Where its window begins. */
  align?: "start" | "end";
  /** Missing for whoever only looks. */
  id?: string | undefined;
}) {
  const { records, zone } = useSource();
  const shown = finished ? dayIn(new Date(finished), zone) : due;
  const title = shown ? wholeDay(shown) : undefined;
  const look = "flex h-(--ctl-xs) min-w-14 items-center justify-end rounded-md px-1";
  const day = (
    <span aria-hidden className="contents">
      <DayOf {...{ due, finished }} />
    </span>
  );
  if (!id)
    return (
      <span {...{ title }} className={look}>
        <span className="sr-only">{dueIn(due)}</span>
        {day}
      </span>
    );
  return (
    <DayPicker
      {...{ align }}
      value={due ?? ""}
      pick={(next) => records.set({ kind: "task", id, column: "due" }, next)}
      aria-label={due ? dueIn(due) : "Add a date"}
      {...{ title }}
      className={cn(
        look,
        "relative hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) max-sm:after:absolute max-sm:after:-inset-y-2.5 max-sm:after:inset-x-0",
      )}
    >
      {day}
    </DayPicker>
  );
}
