import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";

export type Part = { name: string; count?: ReactNode; shows: ReactNode };

/** The names of the parts of a record, of which one is open. Arrow keys lead from one to the next. */
export function PartRow({
  id,
  label,
  parts,
  open,
  choose,
  className,
}: {
  /** Names the place that shows the open one. */
  id: string;
  label: string;
  parts: Part[];
  open: string;
  choose: (name: string) => void;
  className: string;
}) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [open]);
  return (
    <div
      ref={row}
      role="tablist"
      aria-label={label}
      onKeyDown={(event) => {
        const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const next = by && parts[parts.findIndex(({ name }) => name === open) + by];
        if (!next) return;
        event.preventDefault();
        choose(next.name);
        row.current?.querySelector<HTMLElement>(`[data-part="${next.name}"]`)?.focus();
      }}
      className={cn(
        "no-scrollbar sticky top-0 z-10 flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-stretch gap-(--space-4) overflow-x-auto border-b border-hair bg-panel max-sm:h-11",
        className,
      )}
    >
      {parts.map(({ name, count }) => (
        <button
          key={name}
          type="button"
          role="tab"
          data-part={name}
          aria-selected={name === open}
          aria-controls={id}
          tabIndex={name === open ? 0 : -1}
          onClick={() => choose(name)}
          className={cn(
            "relative flex shrink-0 items-center gap-1.5 text-text-2 -outline-offset-2 hover:text-foreground",
            name === open &&
              "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground",
          )}
        >
          {name}
          {count}
        </button>
      ))}
    </div>
  );
}
