import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

/**
 * The edge of a column that somebody drags, or moves with the arrow keys once it has the keyboard.
 * A double click or Enter gives the column the width that the look has for it.
 */
export function Edge({
  label,
  of: side,
  width,
  min,
  max,
  resize,
}: {
  label: string;
  /** The side of the edge on which its column is. */
  of: "left" | "right";
  /** As wide as the column is now, in px. */
  width: number;
  min: number;
  max: number;
  /** Without a width the look decides again. */
  resize: (width?: number) => void;
}) {
  const start = useRef<{ x: number; width: number }>(null);
  const [isDragged, setDragged] = useState(false);
  const to = (next: number) => resize(Math.round(Math.min(max, Math.max(min, next))));
  // To the right a column at the left gets wider, and one at the right narrower.
  const way = side === "left" ? 1 : -1;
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
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { x: event.clientX, width };
          setDragged(true);
        }}
        onPointerMove={({ clientX }) => {
          // A press that does not move leaves the width alone.
          if (start.current && clientX !== start.current.x)
            to(start.current.width + (clientX - start.current.x) * way);
        }}
        onLostPointerCapture={() => {
          start.current = null;
          setDragged(false);
        }}
        onDoubleClick={() => resize()}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (event.key === "ArrowLeft") to(width - 10 * way);
          else if (event.key === "ArrowRight") to(width + 10 * way);
          else if (event.key === "Home") to(min);
          else if (event.key === "End") to(max);
          else if (event.key === "Enter") resize();
          else return;
          event.preventDefault();
          event.stopPropagation();
        }}
        className={cn(
          "absolute inset-y-2 -left-1.5 w-2 cursor-ew-resize touch-none outline-none select-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full after:transition-colors after:delay-100 hover:after:bg-hair-3 focus-visible:after:bg-ring",
          isDragged && "after:bg-hair-3",
        )}
      />
    </div>
  );
}
