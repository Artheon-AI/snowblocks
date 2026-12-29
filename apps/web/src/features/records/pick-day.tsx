import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  addDays,
  dayLabel,
  monthFrom,
  monthName,
  placeInWeek,
  readDay,
  today,
  wholeDay,
  type Day,
} from "@/lib/days";
import { cn } from "@/lib/utils";

const week = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/** Chooses a day: typed as somebody says it, one of the usual ones, or from a month. */
export function PickDay({
  label,
  value,
  isPast = false,
  pick,
}: {
  label: string;
  /** Empty while there is none. */
  value: string;
  /** No day of it lies ahead. */
  isPast?: boolean;
  pick: (day: Day) => void;
}) {
  const now = today();
  const [text, setText] = useState("");
  const [month, setMonth] = useState(monthFrom(value || now, 0));
  const read = readDay(text, now, isPast);
  const chosen = read ?? value;
  const start = addDays(month, -placeInWeek(month));
  const usual = isPast
    ? ([
        ["Today", now],
        ["Yesterday", addDays(now, -1)],
        ["A week ago", addDays(now, -7)],
      ] as const)
    : ([
        ["Today", now],
        ["Tomorrow", addDays(now, 1)],
        ["Next week", readDay("next week", now)!],
      ] as const);
  return (
    <div className="flex flex-col gap-2 p-1.5">
      <input
        autoFocus
        value={text}
        aria-label={label}
        aria-invalid={!!text.trim() && !read}
        autoComplete="off"
        placeholder={
          value
            ? dayLabel(value, now)
            : isPast
              ? "Yesterday, Friday, 1 Dec"
              : "Friday, in 2 weeks, 20 Jan"
        }
        onChange={(event) => {
          setText(event.target.value);
          const day = readDay(event.target.value, now, isPast);
          if (day) setMonth(monthFrom(day, 0));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (read) pick(read);
        }}
        className="surface-field h-(--ctl) w-full min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:h-11 max-sm:text-base"
      />
      <div className="flex gap-1">
        {usual.map(([name, day]) => (
          <Button
            key={name}
            variant="secondary"
            size="xs"
            className="flex-1"
            onClick={() => pick(day)}
          >
            {name}
          </Button>
        ))}
      </div>
      <div className="flex items-center justify-between pl-1.5">
        <span aria-live="polite" className="font-medium">
          {monthName(month)}
        </span>
        <span className="flex">
          <Button
            variant="tool"
            size="icon-xs"
            aria-label="Month before"
            onClick={() => setMonth(monthFrom(month, -1))}
          >
            <ChevronLeft aria-hidden />
          </Button>
          <Button
            variant="tool"
            size="icon-xs"
            aria-label="Month after"
            onClick={() => setMonth(monthFrom(month, 1))}
          >
            <ChevronRight aria-hidden />
          </Button>
        </span>
      </div>
      <div className="grid grid-cols-7 gap-y-0.5 text-center text-xs tabular-nums">
        {week.map((name) => (
          <span key={name} aria-hidden className="pb-0.5 text-text-3">
            {name}
          </span>
        ))}
        {Array.from({ length: 42 }, (_, at) => addDays(start, at)).map((day) => (
          <button
            key={day}
            type="button"
            title={wholeDay(day)}
            aria-label={wholeDay(day)}
            aria-pressed={day === chosen}
            onClick={() => pick(day)}
            className={cn(
              "h-7 rounded-md hover:bg-(--wash-on) max-sm:h-11",
              monthFrom(day, 0) !== month && "text-text-3/70",
              day === now && "font-semibold underline underline-offset-3",
              day === chosen && "bg-primary text-primary-foreground hover:bg-primary",
            )}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
    </div>
  );
}
