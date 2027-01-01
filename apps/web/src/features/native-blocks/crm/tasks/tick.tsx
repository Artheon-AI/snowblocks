import { Check } from "lucide-react";
import type { MouseEvent } from "react";

import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";

/** Where and when a finger pressed a round box last, of whichever task. */
let last = { at: -Infinity, x: 0, y: 0 };
/**
 * Whether this is the second half of a double click or a double tap. A finished task can leave its
 * list at once, and then the next one stands under the pointer. Only of a mouse the browser says so.
 */
function isSecond(event: MouseEvent) {
  const { detail, timeStamp: at, clientX: x, clientY: y } = event;
  if (detail !== 1) return detail > 1;
  if ((event.nativeEvent as PointerEvent).pointerType === "mouse") return false;
  if (at - last.at < 700 && Math.hypot(x - last.x, y - last.y) < 24) return true;
  last = { at, x, y };
  return false;
}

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
      title={does}
      {...(isInTable && { tabIndex: -1, "data-no-focus": "" })}
      aria-label={`${does} ${title}`}
      onClick={(event) => {
        if (isSecond(event)) return;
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
