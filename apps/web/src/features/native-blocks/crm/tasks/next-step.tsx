import { CalendarDays } from "lucide-react";

import { wholeDay, type Day } from "@/lib/days";
import type { Adding, Named } from "@/sync/records/types";
import { readLine } from "./line";

/** The day that a line names, in full, so that "Friday" cannot be the wrong one. */
export function Understood({ line, on }: { line: string; on: Day }) {
  const { day } = readLine(line, on);
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-xs">
      <CalendarDays aria-hidden className="size-3.5 shrink-0 text-icon" />
      <span className={day ? "truncate" : "truncate text-text-3"}>
        {day ? wholeDay(day).replace(/ \d{4}$/, "") : "No date"}
      </span>
    </span>
  );
}

/** The task that a line about this record makes, for whoever has the record. None for an empty one. */
export function stepOf(line: string, on: Day, about: Named, owner: string): Adding[] {
  const { title, day } = readLine(line, on);
  if (!title) return [];
  return [
    {
      ...{ kind: "task", id: crypto.randomUUID() },
      add: { title, ...(day && { due: day }), owner: owner || null, about: [about] },
    },
  ];
}
