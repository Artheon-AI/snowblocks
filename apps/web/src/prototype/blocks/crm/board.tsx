// PROTOTYPE ONLY. The one board of the CRM: deals by their stage, or a list by its own. A card is
// dragged with the pointer, or moved with Shift and an arrow. Stages that end something stand
// together at the right as two places to drop a card on.
import { Plus } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { cn } from "@/lib/utils";

import { openRecord } from "../../nav";
import { useProto } from "../../state";
import type { Row } from "./derive";
import { Dot } from "./marks";
import type { Stage } from "./model";

export type Lane = { stage: Stage; rows: Row[]; sum?: string | undefined };

type Drag = { row: Row; from: string; x: number; y: number; dx: number; dy: number; width: number };

export function Board({
  lanes,
  label,
  card,
  onMove,
  onAdd,
  onLane,
}: {
  lanes: Lane[];
  label: string;
  card: (row: Row) => ReactNode;
  onMove: (row: Row, stage: string) => void;
  onAdd?: ((stage: string) => void) | undefined;
  /** What a press on Won or Lost shows. */
  onLane?: ((stage: string) => void) | undefined;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const [landed, setLanded] = useState<string | null>(null);
  const peek = useProto((s) => s.peek);
  const press = useRef<{ row: Row; from: string; x: number; y: number; card: HTMLElement } | null>(
    null,
  );
  const moved = useRef(false);
  const open = lanes.filter((lane) => !lane.stage.end);
  const ends = lanes.filter((lane) => lane.stage.end);

  const move = (row: Row, from: string, to: string) => {
    if (from === to) return;
    onMove(row, to);
    setLanded(row.key);
    setSaid(
      `${row.rec.name} moved to ${lanes.find((lane) => lane.stage.id === to)?.stage.name ?? to}`,
    );
  };

  const begin = (event: PointerEvent<HTMLElement>, row: Row, from: string) => {
    if (event.button !== 0 || event.pointerType === "touch") return;
    if ((event.target as HTMLElement).closest("button, a, input")) return;
    press.current = { row, from, x: event.clientX, y: event.clientY, card: event.currentTarget };
    moved.current = false;
  };

  // The pointer is followed on the window, so a card can leave the board and come back.
  const latest = useRef({ drag, over, move });
  useEffect(() => {
    latest.current = { drag, over, move };
  });
  useEffect(() => {
    const at = (event: globalThis.PointerEvent) => {
      const start = press.current;
      if (!start) return;
      if (!latest.current.drag) {
        if (Math.hypot(event.clientX - start.x, event.clientY - start.y) < 5) return;
        moved.current = true;
        const rect = start.card.getBoundingClientRect();
        setDrag({
          row: start.row,
          from: start.from,
          x: event.clientX,
          y: event.clientY,
          dx: start.x - rect.left,
          dy: start.y - rect.top,
          width: rect.width,
        });
      } else setDrag((now) => now && { ...now, x: event.clientX, y: event.clientY });
      const lane = document
        .elementsFromPoint(event.clientX, event.clientY)
        .map((element) => element.closest<HTMLElement>("[data-lane]"))
        .find(Boolean);
      setOver(lane?.dataset.lane ?? null);
      // Near an edge the board goes along.
      const edge = box.current?.getBoundingClientRect();
      if (edge && box.current) {
        if (event.clientX > edge.right - 48) box.current.scrollLeft += 12;
        if (event.clientX < edge.left + 48) box.current.scrollLeft -= 12;
      }
    };
    const end = () => {
      const { drag: now, over: to, move: drop } = latest.current;
      press.current = null;
      if (now && to) drop(now.row, now.from, to);
      setDrag(null);
      setOver(null);
    };
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !latest.current.drag) return;
      event.stopPropagation();
      press.current = null;
      setDrag(null);
      setOver(null);
    };
    window.addEventListener("pointermove", at);
    window.addEventListener("pointerup", end);
    window.addEventListener("keydown", key, true);
    return () => {
      window.removeEventListener("pointermove", at);
      window.removeEventListener("pointerup", end);
      window.removeEventListener("keydown", key, true);
    };
  }, []);

  const focusCard = (key: string | undefined) => {
    if (key) box.current?.querySelector<HTMLElement>(`[data-card="${CSS.escape(key)}"]`)?.focus();
  };
  const onKeyDown = (event: KeyboardEvent, row: Row, lane: Lane) => {
    if (event.target !== event.currentTarget || event.metaKey || event.ctrlKey || event.altKey)
      return;
    const order = lanes.map((entry) => entry.stage.id);
    const at = order.indexOf(lane.stage.id);
    const index = lane.rows.indexOf(row);
    const side = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    const down = ["ArrowDown", "j"].includes(event.key)
      ? 1
      : ["ArrowUp", "k"].includes(event.key)
        ? -1
        : 0;
    if (side && event.shiftKey) {
      const to = order[at + side];
      if (!to) return;
      event.preventDefault();
      move(row, lane.stage.id, to);
      requestAnimationFrame(() => focusCard(row.key));
    } else if (side) {
      event.preventDefault();
      for (let next = at + side; next >= 0 && next < open.length; next += side) {
        const rows = open[next]?.rows ?? [];
        const target = rows[Math.min(index, rows.length - 1)];
        if (target) return focusCard(target.key);
      }
    } else if (down) {
      event.preventDefault();
      focusCard(lane.rows[index + down]?.key);
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      event.stopPropagation();
      openRecord(row.rec.ref, event.key === " " ? { force: "peek" } : {});
    }
  };

  const target = (stage: string) => drag !== null && over === stage && drag.from !== stage;

  return (
    <div
      ref={box}
      role="group"
      aria-label={label}
      className={cn(
        "flex min-h-0 flex-1 items-stretch overflow-x-auto overflow-y-hidden px-(--space-2) max-sm:snap-x max-sm:snap-mandatory",
        drag && "cursor-grabbing select-none max-sm:snap-none",
      )}
    >
      <p role="status" className="sr-only">
        {said}
      </p>
      {open.map((lane) => (
        <section
          key={lane.stage.id}
          aria-label={lane.stage.name}
          data-lane={lane.stage.id}
          className={cn(
            "group/lane flex min-h-0 w-64 min-w-56 flex-1 flex-col border-r border-hair px-(--space-2) max-sm:w-[82vw] max-sm:flex-none max-sm:snap-center",
            target(lane.stage.id) && "bg-(--wash-on)",
          )}
        >
          <header className="flex h-(--head-h) shrink-0 items-center gap-1.5 px-1">
            <Dot tone={lane.stage.tone} />
            <h3 className="truncate font-medium">{lane.stage.name}</h3>
            <span className="text-xs text-text-3 tabular-nums">{lane.rows.length}</span>
            <span className="ml-auto text-xs text-text-2 tabular-nums">
              {lane.rows.length > 0 && lane.sum}
            </span>
            {onAdd && (
              <button
                type="button"
                aria-label={`Add to ${lane.stage.name}`}
                title={`Add to ${lane.stage.name}`}
                onClick={() => onAdd(lane.stage.id)}
                className="-mr-1 grid size-6 shrink-0 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Plus className="size-3.5" />
              </button>
            )}
          </header>
          <ul className="hover-scrollbar -mx-1 flex min-h-0 flex-1 flex-col gap-(--space-2) overflow-y-auto px-1 pb-(--space-4)">
            {lane.rows.map((row) => (
              <li key={row.key}>
                <article
                  data-card={row.key}
                  data-on={peek === row.rec.ref ? "" : undefined}
                  tabIndex={0}
                  aria-label={`${row.rec.name}, ${lane.stage.name}`}
                  onPointerDown={(event) => begin(event, row, lane.stage.id)}
                  onClick={() => {
                    if (!moved.current) openRecord(row.rec.ref);
                    moved.current = false;
                  }}
                  onKeyDown={(event) => onKeyDown(event, row, lane)}
                  className={cn(
                    CARD,
                    "cursor-grab hover:border-hair-3 data-on:border-hair-3 data-on:bg-(--card-hover)",
                    drag?.row.key === row.key && "opacity-40",
                    landed === row.key && "flash",
                  )}
                >
                  {card(row)}
                </article>
              </li>
            ))}
            {target(lane.stage.id) && (
              <li
                aria-hidden
                className="h-14 shrink-0 rounded-lg border border-dashed border-hair-3"
              />
            )}
          </ul>
        </section>
      ))}
      {ends.length > 0 && (
        <div className="flex w-36 shrink-0 flex-col gap-(--space-2) p-(--space-2) max-sm:w-[60vw] max-sm:snap-center">
          {ends.map((lane) => (
            <button
              key={lane.stage.id}
              type="button"
              data-lane={lane.stage.id}
              onClick={() => onLane?.(lane.stage.id)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-lg border border-transparent px-(--space-3) py-(--space-2-5) text-left outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring",
                drag && "flex-1 justify-center border-dashed border-hair-3",
                target(lane.stage.id) && "border-solid bg-(--wash-press)",
              )}
            >
              <span className="flex items-center gap-1.5 font-medium">
                <Dot tone={lane.stage.tone} />
                {lane.stage.name}
              </span>
              <span className="text-xs text-text-2 tabular-nums">
                {lane.rows.length === 0
                  ? "None"
                  : [lane.rows.length, lane.sum].filter(Boolean).join(", ")}
              </span>
            </button>
          ))}
        </div>
      )}
      {drag &&
        createPortal(
          <div
            aria-hidden
            className={cn(
              CARD,
              "pointer-events-none fixed top-0 left-0 z-50 text-sm shadow-(--sh-lift)",
            )}
            style={{
              width: drag.width,
              transform: `translate(${String(drag.x - drag.dx)}px, ${String(drag.y - drag.dy)}px) rotate(1deg)`,
            }}
          >
            {card(drag.row)}
          </div>,
          document.body,
        )}
    </div>
  );
}

const CARD =
  "flex flex-col gap-(--space-2) rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-card) outline-none focus-visible:ring-2 focus-visible:ring-ring";
