import { useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import { Popover, PopoverContent } from "@/components/ui/popover";
import { useToday } from "@/lib/today";
import { onlyCloses } from "@/lib/press-outside";
import { cn } from "@/lib/utils";
import { partsIn, readParts, textIn } from "@/lib/value-parts";
import { linesOf } from "@/sync/records/columns";
import type { FieldType } from "@/sync/records/types";
import { useCell, useColumn } from "@/sync/records/use-records";
import { EditValue } from "./edit-value";
import { partOfEditor, type EditorProps, type Leaving } from "./leaving";
import { PickDay } from "./pick-day";
import { hiddenIn, PickMany } from "./picker";
import { useSource } from "./source";
import { First, Value } from "./value";

/** What Tab goes to. A list has a field beside it that nobody sees. */
const inside = ":is(input, button):not(:disabled, [tabindex='-1'])";

/**
 * Something that opens at a cell or at a line, to change its value. What stands there is what the
 * engine has, which hears of every change at once. So nothing is lost, whichever way they leave.
 */
function Pop({
  place,
  label,
  typed = "",
  isRight = false,
  className,
  leave,
  keeps,
  controlRef,
  shown,
  children,
}: Pick<EditorProps, "place" | "label" | "typed" | "leave" | "controlRef"> & {
  /** The value stands at the right of its cell. */
  isRight?: boolean;
  className: string;
  /** Escape gives up what they did in it. Without this it stays, as in any list to tick. */
  keeps?: { giveUp: () => void };
  shown: ReactNode;
  /** With the letters that somebody typed before it was there. */
  children: (typed: string) => ReactNode;
}) {
  const here = useRef<HTMLDivElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [begun, setBegun] = useState(typed);
  useLayoutEffect(() => {
    if (controlRef) controlRef.current = here.current;
    // The field in it takes the keyboard in the same moment, unless it is not there yet.
    if (!popup.current?.contains(document.activeElement))
      here.current!.focus({ preventScroll: true });
    // It is about the moment in which it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function keydown(event: KeyboardEvent) {
    // A list that opened from it has its own keys.
    if (!popup.current?.contains(event.target as Node)) return;
    // Those of the page and of a table around it are for them here too.
    if (!event.metaKey && !event.ctrlKey) event.stopPropagation();
    if (event.defaultPrevented) return;
    let to: Leaving | undefined;
    if (event.key === "Escape") {
      keeps?.giveUp();
      to = "here";
    } else if (event.key === "Tab") {
      const all = [...popup.current.querySelectorAll<HTMLElement>(inside)];
      const isEnd = event.target === (event.shiftKey ? all[0] : all.at(-1));
      const isSaid = (event.target as HTMLElement).dataset["said"] === "true";
      if (isEnd || isSaid) to = place !== "cell" ? "here" : event.shiftKey ? "left" : "right";
    }
    if (!to) return;
    event.preventDefault();
    leave(to);
  }
  return (
    <Popover
      open
      onOpenChange={(open, { reason }) => {
        if (open) return;
        const isAway = reason === "focus-out" || (reason === "outside-press" && !onlyCloses());
        leave(isAway ? "away" : "here");
      }}
    >
      <div
        ref={here}
        tabIndex={-1}
        onKeyDown={(event) => {
          const isLetter = event.key.length === 1 && !event.metaKey && !event.ctrlKey;
          if (!isLetter || event.target !== event.currentTarget) return;
          event.preventDefault();
          event.stopPropagation();
          setBegun((now) => now + event.key);
        }}
        className={cn(
          "flex w-full min-w-0 items-center px-2 outline-none",
          isRight && "justify-end",
          place === "cell"
            ? "h-full"
            : "h-(--row-h) rounded-md outline-2 -outline-offset-2 outline-ring outline-solid max-sm:h-11",
        )}
      >
        {shown}
      </div>
      <PopoverContent
        ref={popup}
        {...partOfEditor}
        {...(place === "cell" && { "data-in-cell": "" })}
        anchor={here}
        sideOffset={2}
        aria-label={label}
        initialFocus={false}
        finalFocus={false}
        onKeyDown={keydown}
        className={className}
      >
        {children(begun)}
      </PopoverContent>
    </Popover>
  );
}

/** The four fields of a value. */
export function EditMoney({
  is,
  at,
  leave: left,
  ...props
}: EditorProps & { is: Extract<FieldType, { type: "money" }> }) {
  const { records } = useSource();
  const { text, saved } = useCell(records, at);
  const before = readParts(partsIn(saved, is.currencies));
  const [parts, setParts] = useState(() => {
    // What they typed without a currency stays in the one of the value.
    const own = "value" in before && before.value?.currency;
    return partsIn(text, own ? [own, ...is.currencies] : is.currencies);
  });
  const worth = records.worth(at.id);
  const leave = (to: Leaving) => {
    records.leave(at);
    left(to);
  };
  return (
    <Pop
      {...props}
      {...{ leave }}
      isRight={props.place === "cell"}
      keeps={{ giveUp: () => records.cancel(at) }}
      className="w-56 p-2.5"
      shown={<Value is={is} text={text} />}
    >
      {() => (
        <EditValue
          {...{ parts }}
          currencies={is.currencies}
          saved={
            "value" in before && before.value && worth !== undefined
              ? { value: before.value, worth }
              : undefined
          }
          change={(next) => {
            setParts(next);
            records.type(at, textIn(next));
          }}
          done={() => leave("down")}
        />
      )}
    </Pop>
  );
}

/** A day. One that somebody typed counts once it is understood. */
export function EditDay({ is, at, leave: left, ...props }: EditorProps & { is: FieldType }) {
  const { records, zone } = useSource();
  const { text } = useCell(records, at);
  const [before] = useState(text);
  const days = records.daysOf(at, useToday(zone));
  const leave = (to: Leaving) => {
    records.leave(at);
    left(to);
  };
  return (
    <Pop
      {...props}
      {...{ leave }}
      keeps={{ giveUp: () => records.cancel(at) }}
      className="w-60"
      shown={<Value is={is} text={text} />}
    >
      {(typed) => (
        <PickDay
          {...{ typed, days }}
          label={props.label}
          value={before}
          isPast={!!days.last}
          nothing={before && !records.column(at)!.needed ? "No date" : undefined}
          read={(day) => (day ? records.type(at, day) : records.cancel(at))}
          pick={(day, isByKey) => {
            records.type(at, day);
            leave(props.place === "cell" && isByKey ? "down" : "here");
          }}
        />
      )}
    </Pop>
  );
}

/** Everything that a field has several of, in a list to tick: records, or options of the team. */
export function EditLinks({ at, leave: left, ...props }: EditorProps) {
  const { records } = useSource();
  const { is, asks } = useColumn(records, at)!;
  const { text } = useCell(records, at);
  const all = linesOf(text);
  // Whoever is in the trash keeps the link, and nobody sees them here.
  const hidden = hiddenIn(records, at);
  const shown = all.filter((one) => !hidden.includes(one));
  const most = records.fields(at.kind)!.find(({ field }) => field === asks)!.most! - hidden.length;
  return (
    <Pop
      {...props}
      leave={(to) => {
        records.leave(at);
        left(to);
      }}
      className="w-60"
      shown={<First is={is} all={shown} />}
    >
      {(typed) => (
        <PickMany
          {...{ is, typed, most }}
          sets
          label={props.label}
          full={`${String(most)} are the most.`}
          value={shown}
          pick={(next) => records.type(at, [...hidden, ...next].join("\n"))}
        />
      )}
    </Pop>
  );
}
