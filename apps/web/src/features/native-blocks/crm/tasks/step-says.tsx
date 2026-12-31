import { wholeDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import { DayOf } from "./task-day";
import { Tick } from "./tick";
import type { Step } from "./use-step";

/** An open deal without a next step says so, quietly. */
export const NoStep = ({ className }: { className?: string }) => (
  <span className={cn("inline-flex min-w-0 items-center gap-2 text-text-2", className)}>
    <span aria-hidden className="grid size-4 shrink-0 place-items-center">
      <span className="size-1.5 rounded-full bg-mark-amber" />
    </span>
    <span className="truncate">No next step</span>
  </span>
);

/** The day of a step. Without one there is nothing to say. */
export const DayOfStep = ({ day, className }: { day: Step["day"]; className?: string }) =>
  day ? (
    <span title={wholeDay(day)} className={cn("flex shrink-0", className)}>
      <DayOf due={day} finished={undefined} />
    </span>
  ) : null;

/** The round box of a step. One that is not saved yet, or that nobody can press here, only shows. */
export const StepBox = ({
  step: { id, title, isDone, isNew },
  isStill,
  finished,
  className,
}: {
  step: Step;
  isStill: boolean;
  finished?: (act: string) => void;
  className?: string;
}) =>
  isNew || (isStill && !isDone) ? (
    <span
      aria-hidden
      className={cn("size-4 shrink-0 rounded-full border border-hair-3", className)}
    />
  ) : (
    <Tick key={id} {...{ id, title, isDone, finished }} {...(className && { className })} />
  );
