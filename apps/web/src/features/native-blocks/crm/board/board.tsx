import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal, flushSync } from "react-dom";

import { useSource } from "@/features/records/source";
import type { Spot, Top } from "@/features/records/way-back";
import { useCrm } from "@/features/native-blocks/crm/around";
import { recordKinds } from "@/features/native-blocks/crm/kinds";
import { goOnHere, useHeir } from "@/lib/focus";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Query } from "@/sync/records/types";
import { Card, Copy } from "./card";
import type { Acts } from "./card-head";
import { ColumnMenu } from "./column-menu";
import { Column, EndedFoot, Strip, type Handle } from "./column";
import { useDrag, useGlide, type Held } from "./drag";
import { EndedBox, LowEnds } from "./ends";
import { Changes, type Changing } from "./move-menu";
import { sortedAt } from "./sorted";
import { useMoves } from "./use-moves";
import { counted, isEnd, isWorth, type Lane } from "./words";

/** The keyboard goes on with this card. */
type Arrival = { id: string; isByPointer: boolean };
/** Whoever uses the pointer sees no ring around it. Not every browser can be asked for that. */
const quietly = (isQuiet: boolean): object => (isQuiet ? { focusVisible: false } : {});
/** So long a card shows that it was moved just now. */
const LIGHT = 1300;

export type Shown = Lane & { isOpen: boolean };
export type Hands = {
  /** The keyboard goes on with the first card. */
  toFirst: () => void;
};
type Props = {
  /** Opens the form for a new one in this column. Missing for whoever only looks. */
  add: ((stage: string) => void) | undefined;
  /** The column in which it is open, with what is in it. */
  form: { stage: string; is: ReactNode } | undefined;
  /** Those that were added just now. */
  added: string | undefined;
  ref: Ref<Hands>;
  kind: RecordKind;
  label: string;
  /** What is on it, for whoever opens one and goes on from there. */
  query: Query;
  /** The fields that a card shows. */
  shows: readonly string[];
  /** In their order. */
  lanes: Shown[];
  /** What this month is called. */
  month: string;
  start: Spot | undefined;
  leave: (spot: Spot) => void;
  /** The one that the side view shows. */
  opened: string | undefined;
  /** There is room beside the board. */
  hasSide: boolean;
  ticked: ReadonlySet<string>;
  /** Missing for whoever only looks. */
  toggle: ((id: string) => void) | undefined;
  /** Open its page, maybe in a tab of its own. */
  open: (id: string, separate: boolean) => void;
  /** Show it beside the board, or close it there. */
  beside: (id: string) => void;
  /** The side view goes along with the keys. Missing while nothing is open there. */
  follow: ((id: string) => void) | undefined;
  /** Open or fold the column of this stage. */
  turn: (stage: string) => void;
  /** Somebody looks at the card at this place of a column. */
  reach: (stage: string, at: number) => void;
  /** Tick every card of a column. Missing for whoever only looks. */
  selectAll: ((stage: string) => void) | undefined;
  /** Show all that ended like this. */
  asTable: (lane: Lane) => void;
  /** Somebody drags a card, so nothing else may move until they let go. */
  holds: (isHeld: boolean) => void;
  /** These are deleted. */
  untick: () => void;
};

/** Records in columns by a stage. What ended stands together at the right, and opens there. */
export function Board(props: Props) {
  const { ref, kind, label, lanes, month, start, opened, hasSide, ticked, toggle, follow } = props;
  const { query, shows, selectAll, asTable } = props;
  const source = useSource();
  const { arrange } = useCrm();
  const { records } = source;
  const box = useRef<HTMLDivElement>(null);
  const around = useRef<HTMLDivElement>(null);
  /** There is more of it than fits, so somebody who drags may not see where the ends are. */
  const [isWider, setWider] = useState(false);
  const columns = useRef(new Map<string, Handle>());
  const tops = useRef<Record<string, Top>>({ ...start?.tops });
  /** The card that had the keyboard last. */
  const last = useRef(start?.cell);
  const shown = lanes.filter(({ isOpen }) => isOpen);
  const placeOf = (id: string) => {
    const column = shown.findIndex(({ ids }) => ids.includes(id));
    return column < 0 ? undefined : { column, row: shown[column]!.ids.indexOf(id) };
  };
  function reveal(id: string) {
    const place = placeOf(id);
    const card = place && columns.current.get(shown[place.column]!.stage)?.reveal(id);
    return card?.querySelector<HTMLElement>("[data-card]") ?? null;
  }
  function walkTo(id: string | undefined) {
    if (id === undefined) return;
    reveal(id)?.focus({ preventScroll: true });
    if (id !== opened) follow?.(id);
  }
  const isSorted = !!query.sort?.length;
  const moves = useMoves({ lanes, isSorted });
  const glide = useGlide(box);
  /** This card, or with it all that are ticked if it is one of them. */
  const withTicked = (id: string) =>
    ticked.has(id) ? [id, ...moves.onBoard([...ticked]).filter((one) => one !== id)] : [id];
  const [landed, setLanded] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    if (!landed.size) return;
    const timer = setTimeout(() => setLanded(new Set()), LIGHT);
    return () => clearTimeout(timer);
  }, [landed]);
  /** The keyboard goes on with this card, wherever it is now, or with its folded column. */
  const arrive = useEffectEvent(({ id, isByPointer }: Arrival) => {
    const at = lanes.find(({ ids }) => ids.includes(id));
    if (at && !at.isOpen)
      box.current!.querySelector<HTMLElement>(`[data-stage="${CSS.escape(at.stage)}"]`)?.focus({
        // Whoever dropped it at the lower edge goes on with the columns that they look at.
        preventScroll: isByPointer,
        ...quietly(isByPointer),
      });
    else reveal(id)?.focus({ preventScroll: true, ...quietly(isByPointer) });
  });
  const [arriving, setArriving] = useState<Arrival>();
  useLayoutEffect(() => {
    // Right after this, as the card is drawn for it wherever it is.
    if (arriving) queueMicrotask(() => arrive(arriving));
  }, [arriving]);
  /** Move them, light them up, and go on with the first one. */
  function change(ids: string[], does: () => boolean, isByPointer = false) {
    glide();
    // The card is a new one in another column, and whoever holds a key down goes on at once.
    flushSync(() => {
      if (does()) setLanded(new Set(ids));
    });
    setArriving({ id: ids[0]!, isByPointer });
  }
  /**
   * The card with the keyboard. After an undo or a change it can be another element, or gone from
   * the board, and then the one that took its place goes on.
   */
  const focused = useRef<Element>(null);
  const goOn = () => {
    if (!focused.current || focused.current.isConnected) return;
    // A window is over it, and hands the keyboard on once it closes.
    if (document.activeElement?.closest("[role=dialog]:not([data-peek])")) return;
    focused.current = null;
    if (!last.current) return;
    const { id, column, row } = last.current;
    const { ids = [] } = shown.find(({ stage }) => stage === column) ?? {};
    const next = ids[Math.min(row, ids.length - 1)] ?? shown.find((one) => one.ids.length)?.ids[0];
    goOnHere(reveal(id) ?? (next ? reveal(next) : null));
  };
  const goesOn = useEffectEvent(goOn);
  useLayoutEffect(() => queueMicrotask(() => goesOn()), [lanes]);
  useHeir(goOn);
  /** Somebody added it here, maybe further up than they see. The keyboard stays in the form. */
  const { added } = props;
  const isThere = added !== undefined && !!placeOf(added);
  const comeUp = useEffectEvent((id: string) => void reveal(id));
  useEffect(() => {
    if (!added || !isThere) return;
    const timer = setTimeout(() => comeUp(added));
    return () => clearTimeout(timer);
  }, [added, isThere]);
  const drag = useDrag({
    ...{ box, around },
    cardsOf: (id) => (toggle ? withTicked(id) : []),
    placeAt(held, stage, top) {
      const lane = lanes.find((one) => one.stage === stage);
      if (!lane) return undefined;
      const own = new Set(held.ids);
      const rest = lane.ids.filter((id) => !own.has(id));
      const [lead] = held.ids as [string];
      // What has ended has no order by hand, so a card has only its own place there.
      if (isEnd(lane)) {
        if (stage !== held.from) return { stage };
        const before = lane.ids.slice(0, lane.ids.indexOf(lead));
        return { stage, index: before.filter((id) => !own.has(id)).length };
      }
      if (!lane.isOpen) return { stage };
      if (isSorted) return { stage, index: sortedAt(source, query, lead, rest) };
      return { stage, index: columns.current.get(stage)?.rowAt(top) };
    },
    lifted: {
      before: glide,
      changed(isHeld) {
        const { scrollWidth, clientWidth } = box.current ?? { scrollWidth: 0, clientWidth: 0 };
        setWider(isHeld && scrollWidth > clientWidth + 8);
        props.holds(isHeld);
      },
    },
    drop: ({ ids }: Held, { stage, index = 0 }) =>
      change(ids, () => moves.put(ids, stage, index), true),
  });
  const changing: Changing = {
    cardsOf: withTicked,
    stageOf: (id) => moves.laneOf(id)?.stage,
    move: (ids, stage) => change(ids, () => moves.move(ids, stage)),
    remove(ids) {
      records.deleteAll(
        ids.map((one) => ({ kind, id: one })),
        recordKinds[kind].many.toLowerCase(),
      );
      if (ids.length > 1 || ids.some((id) => ticked.has(id))) props.untick();
    },
  };
  useImperativeHandle(ref, () => ({
    toFirst: () => walkTo(shown.find(({ ids }) => ids.length)?.ids[0]),
  }));

  function onKey(event: KeyboardEvent, id: string) {
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    const place = placeOf(id);
    if (!place || metaKey || ctrlKey || altKey) return;
    const { column, row } = place;
    const down = { arrowdown: 1, j: 1, arrowup: -1, k: -1 }[key.toLowerCase()] as
      | 1
      | -1
      | undefined;
    if (shiftKey) {
      const side = ({ ArrowRight: 1, ArrowLeft: -1 } as const)[key];
      if (!side && !down) return;
      event.preventDefault();
      event.stopPropagation();
      if (!toggle) return moves.refuse();
      const ids = withTicked(id);
      if (down) return change([id], () => moves.shift(id, ids, down));
      const goal = moves.beside(id, side!);
      if (goal) change(ids, () => moves.put(ids, goal.stage, 0));
      return;
    }
    if (key === "ArrowRight" || key === "ArrowLeft") {
      const others =
        key === "ArrowRight" ? shown.slice(column + 1) : shown.slice(0, column).reverse();
      const next = others.find(({ ids }) => ids.length);
      walkTo(next?.ids[Math.min(row, next.ids.length - 1)]);
    } else if (down) walkTo(shown[column]!.ids[row + down]);
    else if (key.toLowerCase() === "x" && toggle) toggle(id);
    else if (key === "Enter") {
      // Whoever finished its step with this key can still hold it.
      if (!event.repeat) props.open(id, false);
    } else if (key === " ") props.beside(id);
    else return;
    event.preventDefault();
    event.stopPropagation();
  }
  const doing: Acts = {
    press(event, id) {
      const isMore = event.metaKey || event.ctrlKey;
      if (toggle && (isMore || (event.shiftKey && ticked.size))) toggle(id);
      else props.open(id, isMore);
    },
    key: onKey,
    focus(id) {
      const place = placeOf(id);
      if (place) last.current = { id, column: shown[place.column]!.stage, row: place.row };
      focused.current = document.activeElement;
    },
    tick: (id) => toggle?.(id),
    beside(id) {
      // The keys go on from the card that they opened.
      reveal(id)?.focus({ preventScroll: true });
      props.beside(id);
    },
    hold: drag.press,
  };
  const latest = useRef(doing);
  const change_ = useRef(changing);
  useLayoutEffect(() => void ([latest.current, change_.current] = [doing, changing]));
  const changes = useMemo<Changing>(
    () => ({
      cardsOf: (id) => change_.current.cardsOf(id),
      stageOf: (id) => change_.current.stageOf(id),
      move: (ids, stage) => change_.current.move(ids, stage),
      remove: (ids) => change_.current.remove(ids),
    }),
    [],
  );
  const acts = useMemo<Acts>(
    () => ({
      press: (event, id) => latest.current.press(event, id),
      key: (event, id) => latest.current.key(event, id),
      focus: (id) => latest.current.focus(id),
      tick: (id) => latest.current.tick(id),
      beside: (id) => latest.current.beside(id),
      hold: (event, id) => latest.current.hold(event, id),
    }),
    [],
  );

  const onStart = useEffectEvent(() => {
    // Whoever left a record open beside it goes on there.
    if (last.current && !follow) goOnHere(reveal(last.current.id));
  });
  const onLeave = useEffectEvent((at: HTMLElement) =>
    props.leave({ tops: tops.current, left: at.scrollLeft, cell: last.current }),
  );
  const left = useRef(start?.left ?? 0);
  useLayoutEffect(() => {
    const at = box.current!;
    at.scrollLeft = left.current;
    // Later, because a card that is far from the others is drawn for it.
    const timer = setTimeout(() => onStart());
    const end = () => onLeave(at);
    window.addEventListener("pagehide", end);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pagehide", end);
      end();
    };
  }, []);

  // The side view goes on by itself with keys of its own, and the board goes along.
  const onOpened = useEffectEvent((id: string) => void reveal(id));
  const known = useRef(start && opened);
  useEffect(() => {
    if (known.current === opened) return;
    known.current = opened;
    if (!opened) return;
    // Whoever opened one from a form goes on in that, and nothing moves under their hands.
    if (document.activeElement?.closest("[data-twins]")) return;
    const timer = setTimeout(() => onOpened(opened));
    return () => clearTimeout(timer);
  }, [opened]);

  /** The column that they opened or folded just now. */
  const turned = useRef<string>(undefined);
  const turn = (stage: string) => {
    turned.current = stage;
    props.turn(stage);
  };
  const open = shown.map(({ stage }) => stage).join(" ");
  useLayoutEffect(() => {
    const stage = turned.current;
    turned.current = undefined;
    const part =
      stage && box.current!.querySelector<HTMLElement>(`[data-stage="${CSS.escape(stage)}"]`);
    if (!part) return;
    part.scrollIntoView({ block: "nearest", inline: "nearest" });
    // What they pressed is gone. A menu gives the keyboard back only once it is closed.
    const timer = setTimeout(() =>
      goOnHere(part.matches("[data-fold]") ? part : part.querySelector("[data-fold]")),
    );
    return () => clearTimeout(timer);
  }, [open]);

  const register = useCallback((stage: string, handle: Handle) => {
    columns.current.set(stage, handle);
    return () => void columns.current.delete(stage);
  }, []);
  const note = useCallback((stage: string, top: Top | undefined) => {
    if (top) tops.current[stage] = top;
    else delete tops.current[stage];
  }, []);
  const hasSums = lanes.some(
    ({ sums, ended }) => isWorth(sums) || (!!ended && isWorth(ended.month.sums)),
  );
  const { held, over } = drag;
  const isAimed = ({ stage }: Lane) => over?.stage === stage;
  const addsTo = ({ stage, ended }: Lane) =>
    props.add && !ended
      ? { what: `New ${recordKinds[kind].one.toLowerCase()}`, open: () => props.add!(stage) }
      : undefined;
  const draw = (lane: Lane) => (
    <Column
      key={lane.stage}
      {...{ lane, hasSums, register, note }}
      isAimed={isAimed(lane)}
      dragged={held && { held, gap: isAimed(lane) ? over!.index : undefined }}
      start={start?.tops?.[lane.stage]}
      reach={props.reach}
      adds={addsTo(lane)}
      form={props.form?.stage === lane.stage && props.form.is}
      menu={
        <ColumnMenu
          adds={addsTo(lane)}
          name={lane.option.name}
          count={lane.count}
          selectAll={selectAll && (() => selectAll(lane.stage))}
          asTable={lane.ended && (() => asTable(lane))}
          fold={() => turn(lane.stage)}
          arrange={arrange && (() => arrange(lane.stage))}
        />
      }
      foot={lane.ended && <EndedFoot {...{ lane }} open={() => asTable(lane)} />}
      card={(id) => (
        <Card
          {...{ kind, id, hasSide, acts, shows }}
          from={query}
          stage={lane.option}
          isOpened={id === opened}
          canTick={!!toggle}
          isTicked={ticked.has(id)}
          isTicking={ticked.size > 0}
          isLanded={landed.has(id) || id === added}
        />
      )}
    />
  );
  const folded = lanes.filter(({ ended, isOpen }) => ended && !isOpen);
  const first = held && lanes.find(({ stage }) => stage === held.from);
  const board = (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={cn(
        "flex min-h-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden px-(--space-2) max-sm:snap-x max-sm:snap-mandatory",
        held && "cursor-grabbing select-none max-sm:snap-none",
      )}
    >
      {lanes
        .filter(({ ended }) => !ended)
        .map((lane) =>
          lane.isOpen ? (
            draw(lane)
          ) : (
            <Strip
              key={lane.stage}
              {...{ lane }}
              isAimed={isAimed(lane)}
              open={() => turn(lane.stage)}
            />
          ),
        )}
      {lanes.filter(({ ended, isOpen }) => ended && isOpen).map(draw)}
      {folded.length > 0 && (
        <div className="flex w-34 shrink-0 flex-col gap-(--space-2) p-(--space-2) max-sm:w-[60vw] max-sm:snap-center">
          {folded.map((lane) => (
            <EndedBox
              key={lane.stage}
              {...{ lane, month }}
              isHeld={!!held}
              isAimed={isAimed(lane)}
              open={() => turn(lane.stage)}
            />
          ))}
        </div>
      )}
      {held &&
        first &&
        createPortal(
          <div
            ref={drag.ghost}
            data-ghost=""
            aria-hidden
            className="pointer-events-none fixed top-0 left-0 z-50"
            style={{ width: held.width }}
          >
            {held.ids.length > 1 && (
              <span className="absolute inset-x-1.5 -bottom-1.5 h-4 rounded-lg border border-hair-2 bg-card shadow-(--sh-card)" />
            )}
            <Copy
              {...{ kind, shows }}
              id={held.ids[0]!}
              from={query}
              stage={first.option}
              isTicked={ticked.has(held.ids[0]!)}
            />
            {held.ids.length > 1 && (
              <span className="absolute -top-2 -right-2 grid h-5 min-w-5 place-items-center rounded-full bg-acc-fill px-1.5 text-xs font-semibold text-on-acc tabular-nums">
                {counted(held.ids.length)}
              </span>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
  return (
    <>
      <p role="status" className="sr-only">
        {moves.said}
      </p>
      <Changes value={toggle ? changes : undefined}>
        <div ref={around} className="relative flex min-h-0 flex-1 flex-col">
          {board}
          {held && isWider && folded.length > 0 && <LowEnds lanes={folded} {...{ isAimed }} />}
        </div>
      </Changes>
    </>
  );
}
