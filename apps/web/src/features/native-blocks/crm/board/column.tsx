import { ChevronsLeftRight, Plus } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { Dot } from "@/features/records/value";
import type { Top } from "@/features/records/way-back";
import { cn } from "@/lib/utils";
import { useOf, useShown } from "@/sync/records/use-records";
import type { Held } from "./drag";
import { useCards } from "./use-cards";
import { counted, inShort, isWorth, shortSum, wholeSum, withoutRate, type Lane } from "./words";

export type Handle = {
  /** Bring this card into sight. */
  reveal: (id: string) => HTMLElement | undefined;
  /** Before which of its cards something lands whose upper edge is at this height of the window. */
  rowAt: (top: number) => number;
};
/** What somebody drags over the board. */
export type Dragged = {
  held: Held;
  /** The empty place in this column. */
  gap: number | undefined;
};

/** One stage with its cards, which scroll by themselves. */
export function Column({
  register,
  lane,
  hasSums,
  start,
  note,
  reach,
  menu,
  adds,
  form,
  foot,
  card,
  dragged,
  isAimed,
}: {
  register: (stage: string, handle: Handle) => () => void;
  lane: Lane;
  /** Nothing on a board without amounts says what it is worth. */
  hasSums: boolean;
  start: Top | undefined;
  note: (stage: string, top: Top | undefined) => void;
  /** Somebody looks at the card at this place. */
  reach: (stage: string, at: number) => void;
  menu: ReactNode;
  /** What a new one is called, and how it is added here. Missing where nobody can. */
  adds?: { what: string; open: () => void } | undefined;
  /** The form for a new one, above the cards. */
  form?: ReactNode;
  foot?: ReactNode;
  card: (id: string) => ReactNode;
  dragged: Dragged | undefined;
  /** What is dragged would come here. */
  isAimed: boolean;
}) {
  const { records } = useSource();
  const { stage, option, count } = lane;
  const { held, gap } = dragged ?? {};
  const ids = useMemo(() => {
    const own = new Set(held?.ids);
    return own.size ? lane.ids.filter((id) => !own.has(id)) : lane.ids;
  }, [lane.ids, held]);
  const lead = held?.from === stage ? held.ids[0]! : undefined;
  /** The one under the pointer, if it was here. */
  const ghost = useMemo(() => {
    if (!lead) return undefined;
    const own = new Set(held!.ids);
    const before = lane.ids.slice(0, lane.ids.indexOf(lead));
    return { id: lead, row: before.filter((id) => !own.has(id)).length };
  }, [lane.ids, held, lead]);
  const box = useRef<HTMLUListElement>(null);
  const noteHere = useCallback((top: Top | undefined) => note(stage, top), [note, stage]);
  const cards = useCards(box, { ids, count, start, note: noteHere, held: ghost });
  useLayoutEffect(() => register(stage, cards));
  useShown(records, cards.near);
  const { last } = cards;
  useEffect(() => reach(stage, last), [reach, stage, last, ids.length]);
  const empty = (
    <li
      key="gap"
      data-gap=""
      aria-hidden
      style={{ height: held?.height }}
      className="shrink-0 rounded-lg border border-dashed border-hair-3 bg-(--wash-hover)"
    />
  );
  const all: { id: string; row: number; top?: number; isHeld?: boolean }[] = [...cards.drawn];
  // It keeps its place among the others on the page, or a finger on it would lose it.
  if (ghost) {
    const at = all.findIndex(({ row }) => row >= ghost.row);
    const away = { ...ghost, isHeld: true, ...(cards.heldTop && { top: cards.heldTop }) };
    all.splice(at < 0 ? all.length : at, 0, away);
  }
  const isLast = gap !== undefined && gap >= ids.length && cards.below <= 0;
  return (
    <section
      aria-label={option.name}
      data-stage={stage}
      className={cn(
        "group/lane flex min-h-0 w-64 min-w-56 flex-1 flex-col border-r border-hair px-(--space-2) max-sm:w-[82vw] max-sm:flex-none max-sm:snap-center",
        isAimed && "bg-(--wash-hover)",
      )}
    >
      <header className="flex shrink-0 flex-col justify-center gap-0.5 px-1 pt-(--space-2-5) pb-(--space-2)">
        <div className="flex h-6 items-center gap-1.5">
          <Dot option={option} />
          <h3 className="truncate font-medium" title={option.name}>
            {option.name}
          </h3>
          <span className="text-xs text-text-3 tabular-nums">{counted(count)}</span>
          <span
            className={cn(
              "ml-auto flex shrink-0 items-center opacity-0 group-focus-within/lane:opacity-100 group-hover/lane:opacity-100 has-aria-expanded:opacity-100 max-sm:opacity-100 pointer-coarse:opacity-100",
              !adds && "-mr-1",
            )}
          >
            {menu}
          </span>
          {adds && (
            <Button
              variant="tool"
              size="icon-xs"
              data-add=""
              className="-mr-1 -ml-1.5 shrink-0"
              aria-label={`Add to ${option.name}`}
              title={`Add to ${option.name}`}
              onClick={adds.open}
            >
              <Plus aria-hidden />
            </Button>
          )}
        </div>
        {hasSums && <SumsLine {...{ lane }} />}
      </header>
      {form && <div className="shrink-0 pt-px pb-2">{form}</div>}
      <ul
        ref={box}
        // The first card in sight stays by itself where it is.
        className="hover-scrollbar relative -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pt-px pb-(--space-6) [overflow-anchor:none]"
      >
        {cards.above > 0 && <li aria-hidden className="shrink-0" style={{ height: cards.above }} />}
        {all.flatMap(({ id, row, top, isHeld }) => [
          ...(row === gap && top === undefined && !isHeld ? [empty] : []),
          <Place
            key={id}
            {...{ id, row, top, count, isHeld }}
            observe={cards.observe}
            onFocus={() => cards.hold(id)}
          >
            {card(id)}
          </Place>,
        ])}
        {isLast && empty}
        {adds && !form && !count && gap === undefined && (
          <li>
            <button
              type="button"
              onClick={adds.open}
              className="flex h-(--ctl) w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-hair-2 text-text-3 hover:bg-(--wash-hover) hover:text-foreground max-sm:h-11"
            >
              <Plus aria-hidden className="size-3.5" /> {adds.what}
            </button>
          </li>
        )}
        {cards.below > 0 && <li aria-hidden className="shrink-0" style={{ height: cards.below }} />}
        {foot && <li className="shrink-0">{foot}</li>}
      </ul>
    </section>
  );
}

/** Where a card stands in its column. */
function Place({
  id,
  row,
  top,
  count,
  isHeld = false,
  observe,
  onFocus,
  children,
}: {
  id: string;
  row: number;
  /** It stands far from the others, only to keep the keyboard. */
  top?: number | undefined;
  count: number;
  /** Its copy follows the pointer, and here nobody sees it. */
  isHeld?: boolean | undefined;
  observe: (card: HTMLElement) => () => void;
  onFocus: () => void;
  children: ReactNode;
}) {
  const { records } = useSource();
  const isRead = useOf(records, id, () => !!records.get(id));
  const place = useRef<HTMLLIElement>(null);
  useLayoutEffect(() => observe(place.current!), [observe]);
  return (
    <li
      ref={place}
      {...(isHeld
        ? { "data-held": "", "aria-hidden": true }
        : { "data-id": id, "data-row": row, ...(top !== undefined && { "data-apart": "" }) })}
      data-read={isRead ? "" : undefined}
      aria-setsize={count}
      aria-posinset={row + 1}
      onFocus={onFocus}
      style={top === undefined ? undefined : { top }}
      className={cn(
        top === undefined ? "shrink-0 scroll-my-2" : "absolute inset-x-1",
        isHeld && "pointer-events-none opacity-0",
      )}
    >
      {children}
    </li>
  );
}

function SumsLine({ lane: { option, sums, ended } }: { lane: Lane }) {
  const without = withoutRate(sums);
  const isLikely = !ended && Number(sums.expected) > 0;
  return (
    <p className="flex h-4 min-w-0 items-baseline gap-2 pl-3 text-xs whitespace-nowrap text-text-2 tabular-nums">
      {isWorth(sums) ? (
        <span title={wholeSum(sums)}>{shortSum(sums)}</span>
      ) : (
        <span className="text-text-3">{shortSum({ ...sums, total: "0" })}</span>
      )}
      {isLikely && (
        <span
          className="truncate text-text-3"
          title={
            option.numbers?.["chance"] === undefined
              ? undefined
              : `By the ${String(option.numbers["chance"])}% chance of ${option.name}`
          }
        >
          {shortSum({ ...sums, total: sums.expected! })} expected
        </span>
      )}
      {ended && <span className="truncate text-text-3">last 3 months</span>}
      {without && (
        <span className="shrink-0 text-text-3" title={wholeSum(sums)}>
          {without}
        </span>
      )}
    </p>
  );
}

/** A column that somebody folded. */
export function Strip({ lane, isAimed, open }: { lane: Lane; isAimed: boolean; open: () => void }) {
  const { stage, option, count } = lane;
  return (
    <button
      type="button"
      data-stage={stage}
      data-fold=""
      aria-label={`Expand ${option.name}, ${counted(count)}`}
      title={inShort(lane)}
      onClick={open}
      className={cn(
        "group/strip flex w-10 shrink-0 cursor-pointer flex-col items-center gap-2 border-r border-hair pt-[calc(var(--space-2-5)+9px)] -outline-offset-2 hover:bg-(--wash-hover) max-sm:snap-center",
        isAimed && "bg-(--wash-press) hover:bg-(--wash-press)",
      )}
    >
      <Dot option={option} />
      <span className="max-h-[70%] truncate [writing-mode:vertical-rl]">
        <span className="font-medium">{option.name}</span>{" "}
        <span className="text-xs text-text-3 tabular-nums">{counted(count)}</span>
      </span>
      <ChevronsLeftRight
        aria-hidden
        className="size-3.5 text-icon opacity-0 group-hover/strip:opacity-100"
      />
    </button>
  );
}

/** What ended this month, until somebody opens its column. */
export function EndedBox({ lane, month, open }: { lane: Lane; month: string; open: () => void }) {
  const { stage, option } = lane;
  const { count, sums } = lane.ended!.month;
  const without = withoutRate(sums);
  return (
    <button
      type="button"
      data-stage={stage}
      data-fold=""
      aria-label={`Open ${option.name}`}
      onClick={open}
      className="flex flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-lg border border-transparent px-(--space-3) pt-[3px] pb-(--space-2) text-left hover:bg-(--wash-on)"
    >
      <span className="flex max-w-full items-center gap-1.5 font-medium">
        <Dot option={option} />
        <span className="truncate" title={option.name}>
          {option.name}
        </span>
      </span>
      <span className="text-xs whitespace-pre-line text-text-2 tabular-nums">
        {count
          ? [
              `${counted(count)} in ${month}`,
              ...(isWorth(sums) || without ? [shortSum(sums)] : []),
              ...(without ? [without] : []),
            ].join("\n")
          : `None in ${month}`}
      </span>
    </button>
  );
}

/** Below the last card of what ended, because the column has only the last three months. */
export function EndedFoot({ lane, open }: { lane: Lane; open: () => void }) {
  const { all } = lane.ended!;
  return (
    <Button
      variant="ghost"
      size="sm"
      className="w-full font-normal text-text-2 max-sm:h-11"
      onClick={open}
    >
      {all ? `All ${counted(all)} ${lane.option.name.toLowerCase()}` : "None yet"}
    </Button>
  );
}
