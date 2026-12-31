import { useSource } from "@/features/records/source";
import { dayIn, dayLabel, wholeDay } from "@/lib/days";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";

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
/** The same in its place at the end of a line. The tooltip has the whole day. */
export function TaskDay({ due, finished }: Days) {
  const { zone } = useSource();
  const shown = finished ? dayIn(new Date(finished), zone) : due;
  return (
    <span
      title={shown ? wholeDay(shown) : undefined}
      className="flex h-(--ctl-xs) min-w-14 items-center justify-end rounded-md px-1"
    >
      <span className="sr-only">{dueIn(due)}</span>
      <span aria-hidden className="contents">
        <DayOf {...{ due, finished }} />
      </span>
    </span>
  );
}
