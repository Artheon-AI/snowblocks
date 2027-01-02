import { Check } from "lucide-react";

import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { finishes, isUnmeant, pressed } from "./unmeant";

/** The round box of a task. A press finishes it, or opens it again. */
export function Tick({
  id,
  title,
  isDone,
  finished,
  isInTable = false,
  className,
}: {
  id: string;
  title: string;
  isDone: boolean;
  /** Hears what finishing it is called. */
  finished?: ((act: string) => void) | undefined;
  /** The table has one stop for the keyboard, and keeps it. */
  isInTable?: boolean;
  className?: string;
}) {
  const { records, canEdit } = useSource();
  const look = cn(
    "relative grid size-4 shrink-0 place-items-center rounded-full border",
    isDone ? "border-transparent bg-mark-green text-background" : "border-hair-3 text-transparent",
    className,
  );
  const sign = <Check aria-hidden className="size-2.5" strokeWidth={3} />;
  if (!canEdit)
    return (
      <span role="img" aria-label={isDone ? "Done" : "Not done"} className={look}>
        {sign}
      </span>
    );
  const does = isDone ? "Reopen" : "Finish";
  return (
    <button
      type="button"
      data-box={id}
      title={does}
      {...(isInTable && { tabIndex: -1, "data-no-focus": "" })}
      aria-label={`${does} ${title}`}
      onPointerDown={pressed}
      onClick={(event) => {
        if (isUnmeant(event, id)) return;
        if (!isDone) finishes(id);
        const act = records.complete({ kind: "task", id }, !isDone);
        if (!isDone) finished?.(act);
      }}
      className={cn(
        // A finger needs more room than the box shows.
        "after:absolute after:-inset-2 max-sm:after:-inset-3.75",
        !isDone && "hover:border-mark-green hover:text-mark-green",
        look,
      )}
    >
      {sign}
    </button>
  );
}
