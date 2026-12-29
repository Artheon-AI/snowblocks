// PROTOTYPE ONLY. The parts of a record as tabs. Those that do not fit stand behind "3 more", and
// the open one is always in the row.
import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";

export type Tab = { id: string; name: string; count?: number };

const TAB =
  "relative flex shrink-0 items-center gap-1.5 whitespace-nowrap text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/** Room for the button with the rest of them. */
const MORE = 62;

const Count = ({ of: count }: { of: number | undefined }) =>
  count === undefined ? null : (
    <span className="text-xs font-normal text-text-3 tabular-nums">{count}</span>
  );

export function TabRow({
  tabs,
  tab,
  onTab,
  wide = false,
}: {
  tabs: Tab[];
  tab: string;
  onTab: (id: string) => void;
  wide?: boolean;
}) {
  const row = useRef<HTMLDivElement>(null);
  const probe = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(tabs.length);
  // All of them stand in a row nobody sees, which says how wide each is.
  const sign = JSON.stringify(tabs);
  useLayoutEffect(() => {
    const [own, all] = [row.current, probe.current];
    if (!own || !all) return;
    const measure = () => {
      const { paddingLeft, paddingRight, columnGap } = getComputedStyle(own);
      const gap = Number.parseFloat(columnGap) || 0;
      const room =
        own.clientWidth - Number.parseFloat(paddingLeft) - Number.parseFloat(paddingRight);
      const wides = [...all.children].map((each) => each.getBoundingClientRect().width);
      const whole = wides.reduce((sum, width) => sum + width + gap, -gap);
      if (whole <= room) return setFit(wides.length);
      let used = MORE;
      let count = 0;
      for (const width of wides) {
        used += width + gap;
        if (used > room) break;
        count += 1;
      }
      setFit(Math.max(1, count));
    };
    const observer = new ResizeObserver(measure);
    observer.observe(own);
    observer.observe(all);
    measure();
    return () => observer.disconnect();
  }, [sign]);

  // The open tab takes the last place in the row when it would stand behind the button.
  const at = tabs.findIndex((entry) => entry.id === tab);
  const open = tabs[at];
  const shown = at < fit || !open ? tabs.slice(0, fit) : [...tabs.slice(0, fit - 1), open];
  const rest = tabs.filter((entry) => !shown.includes(entry));

  // With the arrows a tab can come into the row only now, so it gets the keyboard once it is there.
  const wants = useRef(false);
  useEffect(() => {
    if (!wants.current) return;
    wants.current = false;
    row.current?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(tab)}"]`)?.focus();
  }, [tab]);

  return (
    <div
      ref={row}
      className={cn(
        "sticky top-0 z-10 flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-stretch gap-(--space-4) overflow-hidden border-b border-hair bg-panel",
        wide ? "px-(--space-6)" : "px-(--space-5)",
      )}
    >
      <div
        role="tablist"
        aria-label="Parts of the record"
        onKeyDown={(event) => {
          const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
          const next = tabs[at + by];
          if (!by || !next) return;
          event.preventDefault();
          wants.current = true;
          onTab(next.id);
        }}
        className="contents"
      >
        {shown.map((entry) => {
          const on = entry.id === tab;
          return (
            <button
              key={entry.id}
              type="button"
              role="tab"
              data-tab={entry.id}
              aria-selected={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onTab(entry.id)}
              className={cn(
                TAB,
                on &&
                  "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground",
              )}
            >
              {entry.name}
              <Count of={entry.count} />
            </button>
          );
        })}
      </div>
      {rest.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                aria-label={`${String(rest.length)} more tabs`}
                className={cn(TAB, "gap-1 aria-expanded:text-foreground")}
              />
            }
          >
            <span className="tabular-nums">{rest.length} more</span>
            <ChevronDown className="size-3.5 text-icon" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-44">
            <DropdownMenuGroup>
              {rest.map((entry) => (
                <DropdownMenuItem key={entry.id} onClick={() => onTab(entry.id)}>
                  <span className="flex-1">{entry.name}</span>
                  <Count of={entry.count} />
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      <div
        ref={probe}
        aria-hidden
        className="pointer-events-none invisible absolute flex h-0 items-stretch overflow-hidden"
      >
        {tabs.map((entry) => (
          // Each as wide as it is when it is open, so opening one moves nothing out of the row.
          <span key={entry.id} className={cn(TAB, "font-medium")}>
            {entry.name}
            <Count of={entry.count} />
          </span>
        ))}
      </div>
    </div>
  );
}
