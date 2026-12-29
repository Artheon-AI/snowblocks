import {
  useCallback,
  useEffect,
  useEffectEvent,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  type KeyboardEvent,
  type Ref,
} from "react";

import type { Spot, Top } from "@/features/records/way-back";
import { goOnHere } from "@/lib/focus";
import type { RecordKind } from "@/lib/place";
import type { Query } from "@/sync/records/types";
import { Card, type Acts } from "./card";
import { ColumnMenu } from "./column-menu";
import { Column, EndedBox, EndedFoot, Strip, type Handle } from "./column";
import { isWorth, type Lane } from "./words";

export type Shown = Lane & { isOpen: boolean };
export type Hands = {
  /** The keyboard goes on with the first card. */
  toFirst: () => void;
};
type Props = {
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
};

/** Records in columns by a stage. What ended stands together at the right, and opens there. */
export function Board(props: Props) {
  const { ref, kind, label, lanes, month, start, opened, hasSide, ticked, toggle, follow } = props;
  const { query, shows, selectAll, asTable } = props;
  const box = useRef<HTMLDivElement>(null);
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
  useImperativeHandle(ref, () => ({
    toFirst: () => walkTo(shown.find(({ ids }) => ids.length)?.ids[0]),
  }));

  function onKey(event: KeyboardEvent, id: string) {
    const { key, metaKey, ctrlKey, altKey, shiftKey } = event;
    const place = placeOf(id);
    if (!place || metaKey || ctrlKey || altKey || shiftKey) return;
    const { column, row } = place;
    const down = { arrowdown: 1, j: 1, arrowup: -1, k: -1 }[key.toLowerCase()];
    if (key === "ArrowRight" || key === "ArrowLeft") {
      const others =
        key === "ArrowRight" ? shown.slice(column + 1) : shown.slice(0, column).reverse();
      const next = others.find(({ ids }) => ids.length);
      walkTo(next?.ids[Math.min(row, next.ids.length - 1)]);
    } else if (down) walkTo(shown[column]!.ids[row + down]);
    else if (key.toLowerCase() === "x" && toggle) toggle(id);
    else if (key === "Enter") props.open(id, false);
    else if (key === " ") props.beside(id);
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
    },
    tick: (id) => toggle?.(id),
    beside(id) {
      // The keys go on from the card that they opened.
      reveal(id)?.focus({ preventScroll: true });
      props.beside(id);
    },
  };
  const latest = useRef(doing);
  useLayoutEffect(() => void (latest.current = doing));
  const acts = useMemo<Acts>(
    () => ({
      press: (event, id) => latest.current.press(event, id),
      key: (event, id) => latest.current.key(event, id),
      focus: (id) => latest.current.focus(id),
      tick: (id) => latest.current.tick(id),
      beside: (id) => latest.current.beside(id),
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
  const draw = (lane: Lane) => (
    <Column
      key={lane.stage}
      {...{ lane, hasSums, register, note }}
      start={start?.tops?.[lane.stage]}
      reach={props.reach}
      menu={
        <ColumnMenu
          name={lane.option.name}
          count={lane.count}
          selectAll={selectAll && (() => selectAll(lane.stage))}
          asTable={lane.ended && (() => asTable(lane))}
          fold={() => turn(lane.stage)}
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
        />
      )}
    />
  );
  const folded = lanes.filter(({ ended, isOpen }) => ended && !isOpen);
  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className="flex min-h-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden px-(--space-2) max-sm:snap-x max-sm:snap-mandatory"
    >
      {lanes
        .filter(({ ended }) => !ended)
        .map((lane) =>
          lane.isOpen ? (
            draw(lane)
          ) : (
            <Strip key={lane.stage} {...{ lane }} open={() => turn(lane.stage)} />
          ),
        )}
      {lanes.filter(({ ended, isOpen }) => ended && isOpen).map(draw)}
      {folded.length > 0 && (
        <div className="flex w-34 shrink-0 flex-col gap-(--space-2) p-(--space-2) max-sm:w-[60vw] max-sm:snap-center">
          {folded.map((lane) => (
            <EndedBox key={lane.stage} {...{ lane, month }} open={() => turn(lane.stage)} />
          ))}
        </div>
      )}
    </div>
  );
}
