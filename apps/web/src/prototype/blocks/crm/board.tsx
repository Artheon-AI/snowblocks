// PROTOTYPE ONLY. The one board of the CRM: records in columns by a stage. A card is dragged with
// the pointer or a finger, see drag.ts, or moved with Shift and an arrow. A column can be folded.
// Stages that end something stand together at the right as two places to drop a card on, which open
// into columns.
import { ChevronsLeftRight, ChevronsRightLeft, Plus } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

import { openRecord, toggleBeside } from "../../nav";
import { useProto } from "../../state";
import type { Row } from "./derive";
import { useCardDrag, useGlide } from "./drag";
import { Dot } from "./marks";
import type { Stage } from "./model";

export type Lane = {
  stage: Stage;
  rows: Row[];
  /** What its cards come to, and what is likely to come of it. */
  sum?: string | undefined;
  likely?: string | undefined;
  /** For Won and Lost: what the short form says, and what stands under the cards once open. */
  short?: string | undefined;
  foot?: ReactNode;
};

// ---------------------------------------------------------------- folded columns

/** What is folded, by board and stage. Won and Lost start folded, so for them it says open. */
let turned = new Set<string>();
const listeners = new Set<() => void>();
const turn = (key: string) => {
  turned = new Set(turned);
  if (!turned.delete(key)) turned.add(key);
  for (const listener of listeners) listener();
};
const useTurned = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => turned,
  );

const TOOL =
  "grid size-(--ctl-xs) shrink-0 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)";

export function Board({
  id = "board",
  lanes,
  label,
  card,
  onMove,
  onAdd,
  adds = "New deal",
  sorted = true,
  order = [],
  ticked,
  onTick,
  top,
  menu,
}: {
  /** What is folded is kept for each board. */
  id?: string;
  lanes: Lane[];
  label: string;
  card: (row: Row) => ReactNode;
  /** `all` are the cards that move together, and `order` is the column after it, by key. */
  onMove: (row: Row, stage: string, all: Row[], order: string[]) => void;
  onAdd?: ((stage: string) => void) | undefined;
  /** What the button in an empty lane says. */
  adds?: string;
  /** A sorted board places cards itself. Otherwise they stay where they were put. */
  sorted?: boolean;
  /** Every card in the order of the sorting. */
  order?: Row[];
  ticked?: Set<string>;
  onTick?: (row: Row) => void;
  /** What stands over the cards of a column, such as a new one that is being written. */
  top?: ((stage: string) => ReactNode) | undefined;
  /** More for a column, in its head. */
  menu?: (stage: Stage, fold: () => void) => ReactNode;
}) {
  const peek = useProto((s) => s.peek);
  const folds = useTurned();
  const [said, setSaid] = useState("");
  const [landed, setLanded] = useState<string | null>(null);
  const [wide, setWide] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const isOpen = (lane: Lane) =>
    folds.has(`${id}/${lane.stage.id}`) === (lane.stage.end !== undefined);
  const fold = (lane: Lane) => {
    const opens = !isOpen(lane);
    turn(`${id}/${lane.stage.id}`);
    if (opens)
      requestAnimationFrame(() =>
        box.current
          ?.querySelector(`[data-lane="${CSS.escape(lane.stage.id)}"]`)
          ?.scrollIntoView({ block: "nearest", inline: "nearest" }),
      );
  };
  const middle = lanes.filter((lane) => !lane.stage.end);
  const ends = lanes.filter((lane) => lane.stage.end);
  const shown = lanes.filter(isOpen);
  const laneOf = (stage: string) => lanes.find((lane) => lane.stage.id === stage);

  const move = (rows: Row[], from: string, to: string, index: number) => {
    const [lead] = rows;
    if (!lead) return;
    const keys = rows.map((row) => row.key);
    const now = laneOf(to)?.rows.map((row) => row.key) ?? [];
    const rest = now.filter((key) => !keys.includes(key));
    const next = [...rest.slice(0, index), ...keys, ...rest.slice(index)];
    if (from === to && rows.length === 1 && (sorted || next.join() === now.join())) return;
    onMove(lead, to, rows, next);
    setLanded(lead.key);
    const name = laneOf(to)?.stage.name ?? to;
    const what = rows.length === 1 ? lead.rec.name : `${String(rows.length)} cards`;
    setSaid(
      from === to
        ? `${what}, place ${String(index + 1)} of ${String(next.length)} in ${name}`
        : `${what} moved to ${name}`,
    );
  };

  const place = (row: Row, stage: string): number | undefined => {
    if (!sorted) return undefined;
    const at = new Map(order.map((entry, index) => [entry.key, index]));
    const mine = at.get(row.key) ?? 0;
    return (laneOf(stage)?.rows ?? []).filter(
      (other) => other.key !== row.key && (at.get(other.key) ?? 0) < mine,
    ).length;
  };
  const { box, ghost, held, over, onPointerDown, wasDrag } = useCardDrag({
    rowsOf: (row) =>
      ticked?.has(row.rec.ref)
        ? [
            row,
            ...lanes
              .flatMap((lane) => lane.rows)
              .filter((one) => one.key !== row.key && ticked.has(one.rec.ref)),
          ]
        : [row],
    place,
    onDrop: (holding, to) => move(holding.rows, holding.from, to.lane, to.index),
  });
  const glide = useGlide(held !== null || landed !== null);
  useLayoutEffect(() => glide(box.current));
  useEffect(() => {
    if (!landed) return;
    const timer = window.setTimeout(() => setLanded(null), 1300);
    return () => window.clearTimeout(timer);
  }, [landed]);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const measure = () => setWide(element.scrollWidth > element.clientWidth + 8);
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, [box, shown.length]);

  const focusCard = (key: string | undefined) => {
    if (!key) return;
    const found = box.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(key)}"]`);
    found?.focus({ preventScroll: true });
    found?.scrollIntoView({ block: "nearest", inline: "nearest" });
  };
  // The side view can go on by itself, with its own arrows, and the board goes along.
  useEffect(() => {
    // Whoever is typing a new deal keeps it in sight.
    if (!peek || document.activeElement?.closest('[aria-label="Already open"]')) return;
    const card = box.current?.querySelector<HTMLElement>("[data-card][data-on]");
    card?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [peek, box]);
  /** The arrows go from card to card, and the side view shows the one they are on. */
  const walkTo = (to: Row | undefined) => {
    if (!to) return;
    focusCard(to.key);
    if (peek) openRecord(to.rec.ref, { beside: true, step: true });
  };
  const onKeyDown = (event: KeyboardEvent, row: Row, lane: Lane) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey)
      return;
    const index = lane.rows.indexOf(row);
    const side = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const key = event.key.toLowerCase();
    const down =
      event.key === "ArrowDown" || key === "j"
        ? 1
        : event.key === "ArrowUp" || key === "k"
          ? -1
          : 0;
    const take = () => {
      event.preventDefault();
      event.stopPropagation();
    };
    if (side && event.shiftKey) {
      const to = lanes[lanes.indexOf(lane) + side]?.stage.id;
      if (!to) return;
      take();
      move([row], lane.stage.id, to, place(row, to) ?? 0);
      requestAnimationFrame(() => focusCard(row.key));
    } else if (down && event.shiftKey) {
      take();
      if (sorted) return setSaid("This board is sorted, so cards keep that order");
      const to = index + down;
      if (to < 0 || to >= lane.rows.length) return;
      move([row], lane.stage.id, lane.stage.id, to);
      requestAnimationFrame(() => focusCard(row.key));
    } else if (side) {
      take();
      for (let next = shown.indexOf(lane) + side; next >= 0 && next < shown.length; next += side) {
        const rows = shown[next]?.rows ?? [];
        const target = rows[Math.min(index, rows.length - 1)];
        if (target) return walkTo(target);
      }
    } else if (down) {
      take();
      walkTo(lane.rows[index + down]);
    } else if (key === "x" && onTick) {
      take();
      onTick(row);
    } else if (event.key === "Enter" || event.key === " ") {
      take();
      if (event.key === " ") toggleBeside(row.rec.ref);
      else openRecord(row.rec.ref);
    }
  };

  const aims = (stage: string) => held !== null && over?.lane === stage;
  const holds = (row: Row) => held?.rows.some((one) => one.key === row.key) ?? false;

  const gap = held && (
    <li
      key="gap"
      data-gap=""
      aria-hidden
      style={{ height: held.height }}
      className="shrink-0 rounded-lg border border-dashed border-hair-3 bg-(--wash-hover)"
    />
  );
  const column = (lane: Lane) => {
    const { stage } = lane;
    const target = aims(stage.id);
    const first = top?.(stage.id);
    let index = 0;
    const total = lane.rows.filter((row) => !holds(row)).length;
    return (
      <section
        key={stage.id}
        aria-label={stage.name}
        data-lane={stage.id}
        className={cn(
          "group/lane flex min-h-0 w-64 min-w-56 flex-1 flex-col border-r border-hair px-(--space-2) max-sm:w-[82vw] max-sm:flex-none max-sm:snap-center",
          target && "bg-(--wash-hover)",
        )}
      >
        <header className="flex shrink-0 flex-col justify-center gap-0.5 px-1 pt-(--space-2-5) pb-(--space-2)">
          <div className="flex h-6 items-center gap-1.5">
            <Dot tone={stage.tone} />
            <h3 className="truncate font-medium" title={stage.name}>
              {stage.name}
            </h3>
            <span className="text-xs text-text-3 tabular-nums">{lane.rows.length}</span>
            <span className="-mr-1 ml-auto flex shrink-0 items-center">
              <span className="flex opacity-0 group-focus-within/lane:opacity-100 group-hover/lane:opacity-100 has-aria-expanded:opacity-100 max-sm:opacity-100">
                {menu?.(stage, () => fold(lane)) ?? (
                  <button
                    type="button"
                    aria-label={`Collapse ${stage.name}`}
                    title="Collapse"
                    onClick={() => fold(lane)}
                    className={TOOL}
                  >
                    <ChevronsRightLeft className="size-3.5" />
                  </button>
                )}
              </span>
              {onAdd && !stage.end && (
                <button
                  data-changes
                  type="button"
                  aria-label={`Add to ${stage.name}`}
                  title={`Add to ${stage.name}`}
                  onClick={() => onAdd(stage.id)}
                  className={TOOL}
                >
                  <Plus className="size-3.5" />
                </button>
              )}
            </span>
          </div>
          {lanes.some((one) => one.sum) && (
            <p className="flex h-4 min-w-0 items-baseline gap-2 pl-3 text-xs text-text-2 tabular-nums">
              {lane.sum ?? <span className="text-text-3">€0</span>}
              {lane.likely && (
                <span
                  className="truncate text-text-3"
                  title={`By the ${String(stage.chance ?? 0)}% chance of ${stage.name}`}
                >
                  {lane.likely}
                </span>
              )}
            </p>
          )}
        </header>
        <ul
          data-cards=""
          data-keep={`lane/${stage.id}`}
          className="hover-scrollbar relative -mx-1 flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto px-1 pt-px pb-(--space-6)"
        >
          {first && <li className="shrink-0">{first}</li>}
          {lane.rows.map((row) => {
            const lifted = holds(row);
            const before = target && !lifted && over?.index === index;
            if (!lifted) index += 1;
            return [
              before && gap,
              <li
                key={row.key}
                data-key={row.key}
                data-held={lifted ? "" : undefined}
                // It stays in the page while it is held, because a finger stays on it.
                className={cn("shrink-0", lifted && "pointer-events-none absolute opacity-0")}
              >
                <article
                  data-card={row.key}
                  data-on={peek === row.rec.ref ? "" : undefined}
                  data-ticked={ticked?.has(row.rec.ref) ? "" : undefined}
                  tabIndex={0}
                  aria-label={`${row.rec.name}, ${stage.name}`}
                  aria-keyshortcuts="Shift+ArrowRight Shift+ArrowLeft X"
                  onPointerDown={(event) => onPointerDown(event, row, stage.id)}
                  onClick={(event) => {
                    if (wasDrag()) return;
                    if (
                      onTick &&
                      (event.metaKey || event.ctrlKey || (event.shiftKey && ticked?.size))
                    )
                      return onTick(row);
                    openRecord(row.rec.ref);
                  }}
                  onKeyDown={(event) => onKeyDown(event, row, lane)}
                  className={cn(
                    CARD,
                    "group/card cursor-grab hover:border-hair-3 data-on:border-hair-3 data-on:bg-(--card-hover) data-ticked:border-hair-3 data-ticked:bg-(--card-hover)",
                    landed === row.key && !held && "flash",
                  )}
                >
                  {card(row)}
                </article>
              </li>,
            ];
          })}
          {target && (over?.index ?? 0) >= total && gap}
          {lane.rows.length === 0 && !target && !first && onAdd && !stage.end && (
            <li>
              <button
                data-changes
                type="button"
                onClick={() => onAdd(stage.id)}
                className="flex h-(--ctl) w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-hair-2 text-text-3 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" aria-hidden />
                {adds}
              </button>
            </li>
          )}
          {lane.foot && <li className="shrink-0">{lane.foot}</li>}
        </ul>
      </section>
    );
  };
  const strip = (lane: Lane) => (
    <button
      key={lane.stage.id}
      type="button"
      data-lane={lane.stage.id}
      data-end=""
      aria-label={`Expand ${lane.stage.name}, ${String(lane.rows.length)}`}
      title={`${lane.stage.name}, ${String(lane.rows.length)}${lane.sum ? `, ${lane.sum}` : ""}`}
      onClick={() => fold(lane)}
      className={cn(
        "group/strip flex w-10 shrink-0 flex-col items-center gap-2 border-r border-hair pt-[calc(var(--space-2-5)+9px)] outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:snap-center",
        aims(lane.stage.id) && "bg-(--wash-press) hover:bg-(--wash-press)",
      )}
    >
      <Dot tone={lane.stage.tone} />
      <span className="[writing-mode:vertical-rl]">
        <span className="font-medium">{lane.stage.name}</span>{" "}
        <span className="text-xs text-text-3 tabular-nums">{lane.rows.length}</span>
      </span>
      <ChevronsLeftRight
        aria-hidden
        className="size-3.5 text-icon opacity-0 group-hover/strip:opacity-100"
      />
    </button>
  );
  const closedEnds = ends.filter((lane) => !isOpen(lane));
  const end = (lane: Lane, low = false) => (
    <button
      key={lane.stage.id}
      type="button"
      data-lane={lane.stage.id}
      data-end=""
      aria-label={`Open ${lane.stage.name}`}
      onClick={() => fold(lane)}
      className={cn(
        "flex flex-1 flex-col items-start gap-0.5 rounded-lg border border-transparent px-(--space-3) pt-[3px] pb-(--space-2) text-left outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring",
        held && "border-dashed border-hair-3",
        low && "surface-pop h-16 items-center justify-center",
        aims(lane.stage.id) &&
          (lane.stage.end === "won"
            ? "border-solid border-mark-green bg-(--wash-press)"
            : "border-solid border-mark-red bg-(--wash-press)"),
      )}
    >
      <span className="flex items-center gap-1.5 font-medium">
        <Dot tone={lane.stage.tone} />
        {lane.stage.name}
      </span>
      {!low && (
        <span className="text-xs whitespace-pre-line text-text-2 tabular-nums">
          {lane.short ?? (lane.rows.length === 0 ? "None" : String(lane.rows.length))}
        </span>
      )}
    </button>
  );

  return (
    <div ref={frame} className="relative flex min-h-0 flex-1 flex-col">
      <div
        ref={box}
        role="group"
        data-keep="board"
        aria-label={label}
        className={cn(
          "flex min-h-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden px-(--space-2) max-sm:snap-x max-sm:snap-mandatory",
          held && "cursor-grabbing select-none max-sm:snap-none",
        )}
      >
        <p role="status" className="sr-only">
          {said}
        </p>
        {middle.map((lane) => (isOpen(lane) ? column(lane) : strip(lane)))}
        {ends.filter(isOpen).map(column)}
        {closedEnds.length > 0 && (
          <div className="flex w-34 shrink-0 flex-col gap-(--space-2) p-(--space-2) max-sm:w-[60vw] max-sm:snap-center">
            {closedEnds.map((lane) => end(lane))}
          </div>
        )}
      </div>
      {held && wide && closedEnds.length > 0 && (
        // Won and Lost may be far to the side, so they come to the card.
        <div className="pop-in absolute inset-x-0 bottom-3 z-20 mx-auto flex max-w-sm gap-2 px-3">
          {closedEnds.map((lane) => end(lane, true))}
        </div>
      )}
      {held &&
        createPortal(
          <div
            ref={ghost}
            aria-hidden
            className="pointer-events-none fixed top-0 left-0 z-50 text-sm"
            style={{ width: held.width }}
          >
            {held.rows.length > 1 && (
              <span className="absolute inset-x-1.5 -bottom-1.5 h-4 rounded-lg border border-hair-2 bg-card shadow-(--sh-card)" />
            )}
            <div className={cn(CARD, "relative rotate-[1deg] cursor-grabbing shadow-(--sh-lift)")}>
              {held.rows[0] && card(held.rows[0])}
            </div>
            {held.rows.length > 1 && (
              <span className="bg-accent-fill absolute -top-2 -right-2 grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-xs font-semibold tabular-nums">
                {held.rows.length}
              </span>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}

const CARD =
  "relative flex flex-col gap-(--space-2) rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-card) outline-none select-none focus-visible:ring-2 focus-visible:ring-ring";
