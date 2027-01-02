import type { RefObject } from "react";

import { cn } from "@/lib/utils";
import { useLooks } from "./record-mark";
import { useSource } from "./source";

/** The kinds of entries that somebody can look at alone, of those that there are. */
export function useChoices(available: string[] = []) {
  const { onTimeline } = useSource();
  const lookOf = useLooks();
  const all = [
    ...Object.keys(onTimeline).map((kind) => ({ kind, name: lookOf(kind)?.many ?? kind })),
    { kind: "change", name: "Changes" },
  ].filter(({ kind }) => available.includes(kind));
  return all.length > 1 ? all : [];
}

/** Everything that happened, or one kind of it. */
export function WhatShows({
  choices,
  show,
  choose,
  all,
}: {
  choices: ReturnType<typeof useChoices>;
  /** Missing for everything. */
  show: string | undefined;
  choose: (show: string | undefined) => void;
  /** The button for everything. */
  all: RefObject<HTMLButtonElement | null>;
}) {
  if (!choices.length) return null;
  return (
    <div
      role="group"
      aria-label="What shows"
      className="-mx-2 flex flex-wrap gap-0.5 pb-(--space-4)"
    >
      {[{ kind: undefined, name: "All" }, ...choices].map(({ kind, name }) => (
        <button
          key={name}
          ref={kind ? undefined : all}
          type="button"
          aria-pressed={show === kind}
          onClick={() => choose(kind)}
          className={cn(
            "h-(--ctl-xs) rounded-md px-2 text-text-2 hover:bg-(--wash-hover) hover:text-foreground max-sm:relative max-sm:before:absolute max-sm:before:inset-x-0 max-sm:before:-inset-y-2.5",
            show === kind && "bg-(--wash-on) font-medium text-foreground",
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}
