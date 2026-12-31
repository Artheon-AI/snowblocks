import { wholeDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import { DayOf } from "./task-day";
import { Tick } from "./tick";
import { useStep, type Step } from "./use-step";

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
  isInTable = false,
  className,
}: {
  step: Step;
  isStill: boolean;
  finished?: (act: string) => void;
  /** The table has one stop for the keyboard, and this is none. */
  isInTable?: boolean;
  className?: string;
}) =>
  isNew || (isStill && !isDone) ? (
    <span
      aria-hidden
      className={cn("size-4 shrink-0 rounded-full border border-hair-3", className)}
    />
  ) : (
    <Tick
      key={id}
      {...{ id, title, isDone, finished, isInTable }}
      {...(className && { className })}
    />
  );

/** What a line of a deal says of its next step on the page of a company or a contact. */
export function NextStepOf({ id, className }: { id: string; className: string }) {
  const { step, hasEnded } = useStep(id);
  return step && !hasEnded ? <span className={className}>{step.title}</span> : null;
}
/** The third row of a deal in the lines of a phone. */
export function StepLine({ id }: { id: string }) {
  const { step, isComing, hasEnded } = useStep(id);
  return (
    <span className="h-5 truncate text-text-2">
      {!isComing && !hasEnded && (step?.title ?? "No next step")}
    </span>
  );
}
