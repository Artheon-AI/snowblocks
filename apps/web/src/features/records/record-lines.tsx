import { useEffect, useRef, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { List } from "@/sync/records/list";
import { useShown } from "@/sync/records/use-records";
import { useSource } from "./source";
import { useRows } from "./table/use-rows";

/** The records of a list, one below the other. Only the lines in sight are drawn. */
export function RecordLines({
  label,
  list,
  ids,
  length,
  height: tall,
  line,
}: {
  label: string;
  list: List;
  /** Those that are known, in the order on the screen. */
  ids: string[];
  /** How many there are altogether. */
  length: number;
  /** The class for how high each line is. */
  height: string;
  line: (id: string) => ReactNode;
}) {
  const { records } = useSource();
  /** The page scrolls, and not the list. */
  const box = useRef<HTMLElement>(null);
  const probe = useRef<HTMLSpanElement>(null);
  const { height, from, to } = useRows(box, probe, length);
  useEffect(() => void list.reach(to), [list, to, ids]);
  const shown = ids.slice(from, to);
  useShown(records, shown);
  return (
    <ul
      ref={(now) => void (box.current = now && now.closest<HTMLElement>(".page-scroll"))}
      aria-label={label}
      className="relative border-t border-hair"
      style={{ height: length * height + 1 }}
    >
      <span ref={probe} aria-hidden className={cn("invisible absolute w-0", tall)} />
      {shown.map((id, index) => (
        <li
          key={id}
          aria-posinset={from + index + 1}
          aria-setsize={length}
          style={{ top: (from + index) * height }}
          className={cn("absolute inset-x-0 border-b border-hair", tall)}
        >
          {line(id)}
        </li>
      ))}
    </ul>
  );
}
