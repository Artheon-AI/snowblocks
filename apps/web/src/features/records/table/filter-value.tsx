import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PickDay } from "@/features/records/pick-day";
import { PickMany } from "@/features/records/picker";
import { today } from "@/lib/days";
import { cn } from "@/lib/utils";
import type { Column } from "@/sync/records/types";
import { LONGEST, MOST_VALUES, periodsOf, takesEmpty, waysOf, type Filter } from "./condition";

/** Asks for the way and the value. The list follows with every change. */
export function Asked({
  column,
  operators,
  filter,
  change,
}: {
  column: Column;
  operators: Filter["is"][];
  filter: Filter;
  change: (filter: Filter) => void;
}) {
  return (
    <>
      <div
        role="group"
        aria-label="Condition"
        className="flex flex-wrap gap-0.5 border-b border-hair p-1 pb-1.5"
      >
        {waysOf(column, operators, filter, today()).map(({ is, name, value }) => (
          <button
            key={is}
            type="button"
            aria-pressed={filter.is === is}
            onClick={() => change({ ...filter, is, value })}
            className="h-(--ctl-xs) rounded-md px-1.5 text-xs text-text-2 hover:bg-(--wash-hover) aria-pressed:bg-(--wash-press) aria-pressed:font-medium aria-pressed:text-foreground max-sm:h-9 max-sm:px-2.5"
          >
            {name}
          </button>
        ))}
      </div>
      <Wanted
        key={filter.is}
        {...{ column, operators, filter }}
        change={(value) => change({ ...filter, value })}
      />
      {takesEmpty(column, filter) && (
        <label className="flex h-(--ctl-sm) shrink-0 cursor-pointer items-center gap-2 px-2 text-text-2 max-sm:h-11">
          <Checkbox
            checked={!!filter.orEmpty}
            onCheckedChange={(orEmpty) => change({ ...filter, orEmpty })}
          />
          Or empty
        </label>
      )}
    </>
  );
}

const box =
  "surface-field h-(--ctl) min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 max-sm:h-11 max-sm:text-base";

const no: string[] = [];

/** The value of a condition, in the way that its field and its operator need it. */
function Wanted({
  column: { is: type, label },
  operators,
  filter: { is, value },
  change,
}: {
  column: Column;
  operators: Filter["is"][];
  filter: Filter;
  change: (value: Filter["value"]) => void;
}) {
  if (is === "empty" || is === "filled") return null;
  if (is === "is" || is === "is_not")
    return (
      <PickMany
        {...{ label }}
        is={type}
        value={Array.isArray(value) ? value : no}
        most={MOST_VALUES}
        pick={change}
      />
    );
  if (is === "during")
    return (
      <div role="group" aria-label="Period" className="grid grid-cols-3 gap-1 p-1.5">
        {periodsOf(operators).map((period) => (
          <Button
            key={period}
            size="xs"
            variant={value === period ? "default" : "secondary"}
            aria-pressed={value === period}
            onClick={() => change(period)}
          >
            {period.charAt(0).toUpperCase() + period.slice(1)}
          </Button>
        ))}
      </div>
    );
  if (is === "in_last" || is === "in_next" || is === "more_than_ago")
    return <Days isAgo={is === "more_than_ago"} count={Number(value)} change={change} />;
  if (is === "before" || is === "after")
    return <PickDay {...{ label }} value={String(value)} pick={change} />;
  const isNumber = type.type === "number";
  return (
    <div className="p-1.5">
      <input
        autoFocus
        aria-label={label}
        inputMode={isNumber ? "decimal" : "text"}
        autoComplete="off"
        spellCheck={false}
        maxLength={LONGEST}
        value={String(value)}
        placeholder={isNumber ? "0" : "Text"}
        onChange={(event) =>
          change(isNumber ? event.target.value.replace(/[^\d.,-]/g, "") : event.target.value)
        }
        className={cn(box, "w-full")}
      />
    </div>
  );
}

/** A number of days, typed or one of the usual ones. */
function Days({
  isAgo,
  count,
  change,
}: {
  isAgo: boolean;
  count: number;
  change: (count: number) => void;
}) {
  const [text, setText] = useState(String(count));
  return (
    <div className="flex flex-col gap-2 p-1.5">
      <label className="flex items-center gap-2">
        <input
          autoFocus
          aria-label="Days"
          inputMode="numeric"
          autoComplete="off"
          value={text}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => {
            const next = event.target.value.replace(/\D/g, "").slice(0, 4);
            setText(next);
            if (Number(next)) change(Number(next));
          }}
          className={cn(box, "w-20 text-right tabular-nums")}
        />
        <span className="text-text-2">{isAgo ? "days ago" : "days"}</span>
      </label>
      <div className="flex gap-1">
        {[7, 14, 30, 60, 90].map((usual) => (
          <Button
            key={usual}
            size="xs"
            variant={count === usual ? "default" : "secondary"}
            aria-pressed={count === usual}
            className="flex-1 tabular-nums"
            onClick={() => {
              setText(String(usual));
              change(usual);
            }}
          >
            {usual}
          </Button>
        ))}
      </div>
    </div>
  );
}
