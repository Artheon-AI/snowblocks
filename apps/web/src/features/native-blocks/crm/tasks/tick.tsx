import { Check } from "lucide-react";
import type { MouseEvent } from "react";

import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";

/** Where and when a finger pressed a round box last, of whichever task. */
let last = { at: -Infinity, x: 0, y: 0 };
/** When a press last finished a task, and where the round boxes stood then. */
let finish = { at: -Infinity, boxes: [] as ReturnType<typeof standing> };

/** Where all of them stand, by their middle. */
function standing() {
  return [...document.querySelectorAll<HTMLElement>("button[data-box]")].map((box) => {
    const { x, y, width, height } = box.getBoundingClientRect();
    return { box, id: box.dataset.box!, x: x + width / 2, y: y + height / 2 };
  });
}
/**
 * Whether nobody can have meant this task. A finished one can leave its list at once, and then
 * others move up under the pointer. That counts for the second half of a double click or a double
 * tap, and for whoever goes down the list faster than they see it move. Only of a mouse the browser
 * says which press is a second one, and not each browser tells a finger from it.
 */
function isUnmeant(event: MouseEvent, id: string) {
  const { detail, timeStamp: at, clientX: x, clientY: y } = event;
  // The keyboard presses what has the focus.
  if (detail !== 1) return detail > 1;
  const isNear = (one: { x: number; y: number }, by: number) =>
    Math.hypot(x - one.x, y - one.y) < by;
  // On another page nothing moved up.
  const moved = finish.boxes.some(({ box }) => box.isConnected) ? finish.boxes : [];
  if (at - finish.at < 500 && moved.some((one) => one.id !== id && isNear(one, 16))) return true;
  if ((event.nativeEvent as PointerEvent).pointerType === "mouse") return false;
  if (at - last.at < 700 && isNear(last, 24)) return true;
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
      data-box={id}
      title={does}
      {...(isInTable && { tabIndex: -1, "data-no-focus": "" })}
      aria-label={`${does} ${title}`}
      onClick={(event) => {
        if (isUnmeant(event, id)) return;
        if (!isDone) finish = { at: event.timeStamp, boxes: standing() };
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
