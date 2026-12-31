import { ChevronLeft, ChevronRight } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  addDays,
  dayLabel,
  monthFrom,
  monthName,
  placeInWeek,
  isWithin,
  readDay,
  wholeDay,
  type Day,
  type Days,
} from "@/lib/days";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { useSource } from "./source";

const week = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];

/**
 * Chooses a day: typed as somebody says it, one of the usual ones, or from a month. Today is the day
 * that it is in the workspace.
 */
export function PickDay({
  label,
  value,
  isPast = false,
  days = {},
  typed = "",
  nothing,
  read: said,
  pick,
}: {
  label: string;
  /** Empty while there is none. */
  value: string;
  /** No day of it lies ahead. */
  isPast?: boolean;
  /** No other ones can be chosen. */
  days?: Days;
  /** The first letters, for whoever typed them before it was open. */
  typed?: string;
  /** What taking the day away is called, where that can be done. */
  nothing?: string | undefined;
  /** Another day stands in the field, or none that can be understood. */
  read?: (day: Day | undefined) => void;
  /** Empty for none. */
  pick: (day: Day, isByKey: boolean) => void;
}) {
  const now = useToday(useSource().zone);
  const readIn = (text: string, on: Day) => {
    const day = readDay(text, on, isPast);
    return day && isWithin(day, days) ? day : undefined;
  };
  /** Who typed "tomorrow" before midnight means the day that has begun since. */
  const [{ text, on }, setTyped] = useState({ text: typed, on: now });
  const read = readIn(text, on);
  const [month, setMonth] = useState(monthFrom((read ?? value) || now, 0));
  // It is a day, only none that fits here.
  const other = !read && readDay(text, on);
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
        // Tab goes on from a day that is there already, and else to what can be pressed.
        data-said={!!read}
        autoComplete="off"
        placeholder={
          value
            ? dayLabel(value, now)
            : isPast
              ? "Yesterday, Friday, 1 Dec"
              : "Friday, in 2 weeks, 20 Jan"
        }
        onChange={(event) => {
          setTyped({ text: event.target.value, on: now });
          const day = readIn(event.target.value, now);
          said?.(day);
          if (day) setMonth(monthFrom(day, 0));
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (read) pick(read, true);
        }}
        className="surface-field h-(--ctl) w-full min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:h-11 max-sm:text-base"
      />
      {other && (
        <p role="alert" className="px-1 text-xs text-pretty text-destructive">
          {other > now ? "This day lies ahead." : "This day is too soon."}
        </p>
      )}
      <div className="flex gap-1">
        {usual.map(([name, day]) => (
          <Button
            key={name}
            variant="secondary"
            size="xs"
            className="flex-1"
            disabled={!isWithin(day, days)}
            onClick={({ detail }) => pick(day, !detail)}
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
            disabled={!isWithin(day, days)}
            onClick={({ detail }) => pick(day, !detail)}
            className={cn(
              "h-7 rounded-md enabled:hover:bg-(--wash-on) disabled:opacity-35 max-sm:h-11",
              monthFrom(day, 0) !== month && "text-text-3/70",
              day === now && "font-semibold underline underline-offset-3",
              day === chosen && "bg-primary text-primary-foreground enabled:hover:bg-primary",
            )}
          >
            {Number(day.slice(8))}
          </button>
        ))}
      </div>
      {nothing && (
        <Button
          variant="ghost"
          size="sm"
          className="justify-start text-text-2 max-sm:h-11"
          onClick={({ detail }) => pick("", !detail)}
        >
          {nothing}
        </Button>
      )}
    </div>
  );
}
