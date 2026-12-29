// PROTOTYPE ONLY. The edge of a column that somebody can drag: the page list and the side view.
import { useRef, useState, type PointerEvent } from "react";

import { cn } from "@/lib/utils";

/**
 * Drag it, or use the arrow keys once it has the keyboard. A double click or Enter gives the column
 * the width it had before anyone dragged it.
 */
export function Edge({
  label,
  of: side,
  width,
  min,
  max,
  onWidth,
}: {
  label: string;
  /** The side of the edge its column stands on. */
  of: "left" | "right";
  /** As the column stands now, in px. */
  width: number;
  min: number;
  max: number;
  onWidth: (width: number | null) => void;
}) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const set = (next: number) => onWidth(Math.round(Math.min(max, Math.max(min, next))));
  // To the right is wider for a column at the left, and narrower for one at the right.
  const way = side === "left" ? 1 : -1;
  const end = () => {
    start.current = null;
    setDragging(false);
  };
  return (
    <div className="relative z-20 w-0 shrink-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={label}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { x: event.clientX, width };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          // A press that does not move leaves the width alone.
          if (start.current && event.clientX !== start.current.x)
            set(start.current.width + (event.clientX - start.current.x) * way);
        }}
        onPointerUp={end}
        onPointerCancel={end}
        onDoubleClick={() => onWidth(null)}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (event.key === "ArrowLeft") set(width - 10 * way);
          else if (event.key === "ArrowRight") set(width + 10 * way);
          else if (event.key === "Home") set(min);
          else if (event.key === "End") set(max);
          else if (event.key === "Enter") onWidth(null);
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={cn(
          "absolute inset-y-2 -left-1.5 w-2 cursor-ew-resize touch-none outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full after:bg-transparent after:transition-colors after:delay-100 hover:after:bg-hair-3 focus-visible:after:bg-ring",
          dragging && "after:bg-hair-3",
        )}
      />
    </div>
  );
}
