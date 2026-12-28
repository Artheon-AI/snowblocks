import { Tabs } from "@base-ui/react/tabs";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

type Part = { name: string; count?: ReactNode; shows: ReactNode };

/** The parts of a page, one at a time, each behind a tab. */
export function Parts({
  label,
  parts,
  start,
  opened,
  className,
}: {
  label: string;
  parts: Part[];
  /** The name of the one that is open at first. */
  start: string;
  /** They went to the one with this name. */
  opened?: (name: string) => void;
  className: string;
}) {
  return (
    <Tabs.Root defaultValue={start} onValueChange={(name) => opened?.(name as string)}>
      <Tabs.List
        aria-label={label}
        className={cn(
          "sticky top-0 z-10 flex h-[calc(var(--ctl-lg)+4px)] gap-(--space-4) border-b border-hair bg-panel max-sm:h-11",
          className,
        )}
      >
        {parts.map(({ name, count }) => (
          <Tabs.Tab
            key={name}
            value={name}
            className="relative flex min-w-11 items-center justify-center gap-1.5 text-text-2 -outline-offset-2 after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 hover:text-foreground data-active:font-medium data-active:text-foreground data-active:after:bg-foreground"
          >
            {name}
            {count}
          </Tabs.Tab>
        ))}
      </Tabs.List>
      {parts.map(({ name, shows }) => (
        <Tabs.Panel
          key={name}
          value={name}
          className={cn("pt-(--space-4) pb-(--space-10)", className)}
        >
          {shows}
        </Tabs.Panel>
      ))}
    </Tabs.Root>
  );
}
