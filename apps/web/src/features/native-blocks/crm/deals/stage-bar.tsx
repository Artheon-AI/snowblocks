import { useRef, useState, type KeyboardEvent } from "react";

import { cn } from "@/lib/utils";
import type { Option } from "@/sync/records/types";
import { inDays, type Part } from "./days";

type Of = {
  parts: Part[];
  /** Neither won nor lost, so what lies ahead has a chance. */
  isOpen: boolean;
  isWon: boolean;
  /** It is in its stage for longer than the team wants. */
  isLong: boolean;
  /** Moves the deal there. Without it the bar is only to read. */
  go: ((stage: Option) => void) | undefined;
};

/** What stands below the name of a stage: the days there, or the chance of one that lies ahead. */
function noteOf({ stage, isNow, isBehind, days }: Part, isOpen: boolean) {
  if (isNow && days === 0) return "Today";
  if (days !== undefined && (isNow || isBehind)) return inDays(days);
  const chance = stage.numbers?.["chance"];
  return !isOpen || isBehind || chance === undefined ? "–" : `${String(chance)}%`;
}
/** The same for whoever hears it. */
function saidOf(part: Part, isOpen: boolean) {
  const note = noteOf(part, isOpen);
  if (note === "–") return `${part.stage.name}, no days`;
  return `${part.stage.name}, ${note.endsWith("%") ? `chance ${note}` : note}`;
}
function hintOf({ stage, isNow, isBehind, days }: Part) {
  const { most_days: most, chance } = stage.numbers ?? {};
  if ((isNow || isBehind) && days !== undefined && most !== undefined)
    return isNow && days === 0
      ? `Since today, at most ${inDays(most)} is the target`
      : `${inDays(days)}, at most ${String(most)} is the target`;
  return chance === undefined ? undefined : `Chance ${String(chance)}%`;
}

const looks = {
  whole: {
    bar: "flex min-w-0 rounded-lg border border-hair-2 bg-card shadow-(--sh-card) @max-[26rem]:hidden",
    part: "relative flex h-12 min-w-0 flex-1 flex-col justify-center overflow-hidden border-r border-hair px-(--space-2-5) text-left -outline-offset-2 first:rounded-l-lg last:rounded-r-lg last:border-r-0 @2xl:px-(--space-3)",
  },
  short: {
    bar: "flex gap-1 @[26rem]:hidden",
    part: "group/stage flex h-(--ctl-xs) min-w-0 flex-1 items-center rounded-md max-sm:h-11",
  },
};

/** The stages of a deal in a row, each a press away. In a narrow place they have no names. */
export const StageBar = (of: Of) => (
  <>
    <Bar {...of} look="whole" />
    <Bar {...of} look="short" />
  </>
);

/** Tab stops at it once, the arrows lead from stage to stage, and only Enter or a press moves the deal. */
function Bar({ look, ...of }: Of & { look: keyof typeof looks }) {
  const { parts, isOpen, go } = of;
  const bar = useRef<HTMLDivElement>(null);
  const [chosen, choose] = useState<string>();
  const now = parts.find(({ stage }) => stage.id === chosen) ?? parts.find(({ isNow }) => isNow);
  const stop = (now ?? parts[0])?.stage.id;
  const { bar: around, part: each } = looks[look];
  const Inside = look === "whole" ? Whole : Short;
  if (!go)
    return (
      <ol aria-label="Stage" className={around}>
        {parts.map((part) => (
          <li
            key={part.stage.id}
            aria-label={saidOf(part, isOpen)}
            aria-current={part.isNow ? "step" : undefined}
            title={look === "whole" ? hintOf(part) : part.stage.name}
            className={cn(each, look === "whole" && part.isNow && "bg-(--wash-on)")}
          >
            <Inside {...{ part }} {...of} />
          </li>
        ))}
      </ol>
    );
  function key(event: KeyboardEvent) {
    const { key, ctrlKey, metaKey, altKey, shiftKey } = event;
    if (ctrlKey || metaKey || altKey || shiftKey) return;
    const all = [...bar.current!.querySelectorAll<HTMLElement>("[role=radio]")];
    const at = all.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, Home: 0, End: all.length - 1 }[key];
    if (to === undefined) return;
    event.preventDefault();
    event.stopPropagation();
    all[to]?.focus();
  }
  return (
    <div ref={bar} role="radiogroup" aria-label="Stage" onKeyDown={key} className={around}>
      {parts.map((part) => (
        <button
          key={part.stage.id}
          type="button"
          role="radio"
          aria-checked={part.isNow}
          aria-label={saidOf(part, isOpen)}
          title={look === "whole" ? hintOf(part) : part.stage.name}
          tabIndex={part.stage.id === stop ? 0 : -1}
          onFocus={() => choose(part.stage.id)}
          onClick={() => !part.isNow && go(part.stage)}
          className={cn(
            each,
            look === "whole" && (part.isNow ? "bg-(--wash-on)" : "hover:bg-(--wash-hover)"),
          )}
        >
          <Inside {...{ part }} {...of} />
        </button>
      ))}
    </div>
  );
}

function Whole({ part, isOpen, isWon, isLong }: Of & { part: Part }) {
  const { stage, isNow, isBehind, isLost } = part;
  return (
    <>
      <span
        className={cn(
          "truncate",
          isNow ? "font-semibold" : isBehind ? "text-foreground" : "text-text-2",
        )}
      >
        {stage.name}
      </span>
      <span
        className={cn(
          "truncate text-xs tabular-nums",
          isNow ? (isLong ? "text-(--yellow)" : "text-text-2") : "text-text-3",
        )}
      >
        {noteOf(part, isOpen)}
      </span>
      {(isNow || isBehind) && (
        <span
          aria-hidden
          className={cn(
            "absolute inset-x-0 bottom-0 h-0.5",
            isLost
              ? "bg-mark-red"
              : isWon
                ? "bg-mark-green"
                : isNow
                  ? "bg-foreground"
                  : "bg-foreground/35",
          )}
        />
      )}
    </>
  );
}

const Short = ({ part: { isNow, isBehind, isLost }, isWon, go }: Of & { part: Part }) => (
  <span
    aria-hidden
    className={cn(
      "h-1.5 w-full rounded-full",
      isLost
        ? "bg-mark-red"
        : isWon
          ? "bg-mark-green"
          : isNow || isBehind
            ? "bg-foreground/70"
            : "bg-(--wash-press)",
      go && "group-hover/stage:bg-text-3",
    )}
  />
);
