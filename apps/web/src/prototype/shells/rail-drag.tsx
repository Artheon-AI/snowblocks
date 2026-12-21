// PROTOTYPE ONLY. Dragging in the rail, by pointer.
//
// A press that travels a few pixels lifts the tile: a copy follows the pointer and the tile
// itself dims to mark its slot. As the pointer moves, the other tiles part and the slot slides to
// where the tile would land. Over the middle of a tile it may join, that tile swells instead. On
// release the copy settles into the slot. Let go away from the rail, or press Escape, and
// everything returns to where it was.
//
// Nothing here is the browser's own drag and drop. That draws its own ghost, cannot be animated,
// and is cancelled when the dragged element is redrawn, which is what the first drag used to do.
import {
  createContext,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import type { Drop } from "./rail-model";

/** How far a press travels before it is a drag and not a click. */
const SLOP = 5;
/** How close to the rail's top or foot the pointer starts to scroll it. */
const EDGE = 44;
const SETTLE = { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const SLIDE = "rail-slide";

type Dnd = {
  dragging: string | null;
  /** The tile the dragged one would join, if it is over one. */
  into: string | null;
  press: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
};
const DndContext = createContext<Dnd>({ dragging: null, into: null, press: () => undefined });
export const DndProvider = DndContext.Provider;

/** Whether anything in the rail is being dragged. */
export function useDragging(): boolean {
  return useContext(DndContext).dragging !== null;
}

/** What makes a tile something to drag and something to drop on. `into` allows "drop onto". */
export function useDrag(id: string, options: { into: boolean }) {
  const dnd = useContext(DndContext);
  const flag = (on: boolean) => (on ? "" : undefined);
  return {
    "data-drag": id,
    "data-into": flag(options.into),
    "data-lifted": flag(dnd.dragging === id),
    "data-drop-into": flag(dnd.into === id),
    draggable: false,
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => dnd.press(id, event),
  };
}

type Session = {
  id: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  source: HTMLElement;
  /** The copy under the pointer, once the press has become a drag. */
  ghost: HTMLElement | null;
  /** What a release would do now. */
  over: Drop | null;
  /** The last place between tiles the pointer chose. The slot is drawn there. */
  slot: Drop | null;
  frame: number;
};
type Landing = { ghost: HTMLElement; id: string };

const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const tileOf = (box: HTMLElement, id: string) =>
  box.querySelector<HTMLElement>(`[data-drag="${CSS.escape(id)}"]`);
const sameDrop = (a: Drop | null, b: Drop | null) => a?.target === b?.target && a?.zone === b?.zone;

/** Where every row and folder tray stands on screen, mid-slide or not. */
function stand(box: HTMLElement): Map<string, DOMRect> {
  const rects = new Map<string, DOMRect>();
  for (const part of box.querySelectorAll<HTMLElement>("[data-flip]"))
    rects.set(part.dataset.flip ?? "", part.getBoundingClientRect());
  return rects;
}

/**
 * Start every row that changed place from where it stood, and let it slide home. `atRest` runs
 * once nothing is sliding any more, which is the moment to measure where things will end up.
 */
function slide(box: HTMLElement, was: Map<string, DOMRect>, atRest: () => void) {
  const parts = [...box.querySelectorAll<HTMLElement>("[data-flip]")];
  for (const part of parts)
    for (const running of part.getAnimations()) if (running.id === SLIDE) running.cancel();
  atRest();
  if (calm()) return;
  const moves = new Map<Element, { x: number; y: number }>();
  for (const part of parts) {
    const old = was.get(part.dataset.flip ?? "");
    if (!old) continue;
    const now = part.getBoundingClientRect();
    moves.set(part, { x: old.left - now.left, y: old.top - now.top });
  }
  for (const [part, move] of moves) {
    // A row in a folder already travels with its tray.
    const tray = part.parentElement?.closest("[data-flip]");
    const carried = tray ? moves.get(tray) : undefined;
    const x = move.x - (carried?.x ?? 0);
    const y = move.y - (carried?.y ?? 0);
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
    part.animate(
      [{ transform: `translate(${String(x)}px, ${String(y)}px)` }, { transform: "none" }],
      { ...SETTLE, id: SLIDE },
    );
  }
}

/** The click that follows a drag belongs to the drag, not to whatever is under the pointer. */
function swallowClick() {
  const stop = (event: MouseEvent) => {
    event.stopPropagation();
    event.preventDefault();
  };
  window.addEventListener("click", stop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener("click", stop, { capture: true }), 0);
}

/**
 * The rail's drag. Give it the arrangement and how a drop changes one; it gives back the
 * arrangement to draw, which while dragging already shows the tile in the slot it would take.
 */
export function useRailDrag<T>({
  scroller,
  entries,
  arrange,
  onDrop,
}: {
  /** The element that scrolls and holds every tile. */
  scroller: RefObject<HTMLDivElement | null>;
  entries: T;
  arrange: (entries: T, dragged: string, to: Drop) => T;
  onDrop: (dragged: string, to: Drop) => void;
}): { dnd: Dnd; shown: T } {
  const [dragging, setDragging] = useState<string | null>(null);
  const [into, setInto] = useState<string | null>(null);
  // The slot belongs to the arrangement it was chosen in. Once a drop changes the arrangement
  // the slot is void, without anything having to clear it in the same instant.
  const [slot, setSlot] = useState<{ drop: Drop; base: T } | null>(null);
  const session = useRef<Session | null>(null);
  /** Set just before the rail is rearranged: where things stood, and a copy to settle after. */
  const pending = useRef<{ was: Map<string, DOMRect>; land?: Landing } | null>(null);
  const busy = useRef(false);
  const live = useRef({ entries, onDrop });
  useLayoutEffect(() => {
    live.current = { entries, onDrop };
  }, [entries, onDrop]);

  const shown = useMemo(
    () =>
      dragging !== null && slot?.base === entries ? arrange(entries, dragging, slot.drop) : entries,
    [arrange, dragging, entries, slot],
  );

  const control = useMemo(() => {
    /** What the pointer is over: the nearest tile, and which part of it. */
    const target = (s: Session): Drop | null => {
      const box = scroller.current;
      if (!box) return null;
      const view = box.getBoundingClientRect();
      const inside =
        s.x > view.left - 24 &&
        s.x < view.right + 56 &&
        s.y > view.top - 24 &&
        s.y < view.bottom + 24;
      if (!inside) return null;
      const folder = s.id.startsWith("f:");
      let best: { tile: HTMLElement; box: DOMRect; away: number } | null = null;
      for (const tile of box.querySelectorAll<HTMLElement>("[data-drag]")) {
        const rect = tile.getBoundingClientRect();
        const away = s.y < rect.top ? rect.top - s.y : s.y > rect.bottom ? s.y - rect.bottom : 0;
        if (!best || away < best.away) best = { tile, box: rect, away };
      }
      if (!best) return null;
      const id = best.tile.dataset.drag ?? "";
      // Over its own slot, or inside the folder being dragged, the slot stays where it is.
      if (id === s.id) return s.slot;
      if (folder && best.tile.closest(`[data-folder="${CSS.escape(s.id)}"]`)) return s.slot;
      const y = (s.y - best.box.top) / best.box.height;
      const zone: Drop["zone"] =
        best.tile.dataset.into !== undefined && !folder && y > 0.28 && y < 0.72
          ? "into"
          : y < 0.5
            ? "before"
            : "after";
      return { target: id, zone };
    };

    const aim = (s: Session) => {
      const box = scroller.current;
      const next = target(s);
      if (sameDrop(next, s.over)) return;
      s.over = next;
      setInto(next?.zone === "into" ? next.target : null);
      // Over a tile it may join, the slot keeps its place, so nothing shifts under the pointer.
      if (next?.zone === "into" || sameDrop(next, s.slot)) return;
      s.slot = next;
      if (box) pending.current = { was: stand(box) };
      setSlot(next ? { drop: next, base: live.current.entries } : null);
    };

    const follow = (s: Session) => {
      if (!s.ghost) return;
      s.ghost.style.transform = `translate3d(${String(s.x - s.startX)}px, ${String(s.y - s.startY)}px, 0)`;
    };

    /** The press has become a drag: make the copy and lift it. */
    const lift = (s: Session) => {
      const rect = s.source.getBoundingClientRect();
      const ghost = document.createElement("div");
      ghost.className = "rail-ghost";
      ghost.setAttribute("aria-hidden", "true");
      Object.assign(ghost.style, {
        left: `${String(rect.left)}px`,
        top: `${String(rect.top)}px`,
        width: `${String(rect.width)}px`,
        height: `${String(rect.height)}px`,
      });
      const plate = document.createElement("div");
      const copy = s.source.cloneNode(true) as HTMLElement;
      for (const name of copy.getAttributeNames()) {
        const keep = name === "data-c" || name === "data-on";
        if ((name.startsWith("data-") && !keep) || name.startsWith("aria-") || name === "id")
          copy.removeAttribute(name);
      }
      copy.tabIndex = -1;
      plate.append(copy);
      ghost.append(plate);
      document.body.append(ghost);
      s.ghost = ghost;
      // One frame at rest, so the lift is a movement and not a state.
      requestAnimationFrame(() => {
        ghost.dataset.up = "";
      });
      document.documentElement.classList.add("rail-dragging");
      setDragging(s.id);

      // Near the top or the foot, the rail scrolls under the pointer.
      const tick = () => {
        const box = scroller.current;
        if (session.current !== s) return;
        if (box) {
          const view = box.getBoundingClientRect();
          const beside = s.x > view.left - 24 && s.x < view.right + 56;
          const up = view.top + EDGE - s.y;
          const down = s.y - (view.bottom - EDGE);
          const speed = !beside
            ? 0
            : up > 0
              ? -Math.min(10, up / 4)
              : down > 0
                ? Math.min(10, down / 4)
                : 0;
          if (speed !== 0) {
            const before = box.scrollTop;
            box.scrollTop += speed;
            if (box.scrollTop !== before) aim(s);
          }
        }
        s.frame = requestAnimationFrame(tick);
      };
      s.frame = requestAnimationFrame(tick);
    };

    const move = (event: PointerEvent) => {
      const s = session.current;
      if (!s) return;
      // The button came up somewhere this window never heard about, such as over a menu.
      if ((event.buttons & 1) === 0) {
        end(false);
        return;
      }
      s.x = event.clientX;
      s.y = event.clientY;
      if (!s.ghost) {
        if (Math.hypot(s.x - s.startX, s.y - s.startY) < SLOP) return;
        lift(s);
      }
      follow(s);
      aim(s);
    };

    /** Send the copy to `home`, where its tile will rest, then let the tile take over. */
    const land = ({ ghost }: Landing, home: DOMRect | undefined) => {
      const done = () => {
        setDragging(null);
        setSlot(null);
        busy.current = false;
      };
      if (!home || calm()) {
        done();
        ghost.remove();
        return;
      }
      const finish = () => {
        // In one step, so the tile is whole again in the frame the copy goes.
        flushSync(done);
        ghost.remove();
      };
      const x = home.left - Number.parseFloat(ghost.style.left);
      const y = home.top - Number.parseFloat(ghost.style.top);
      delete ghost.dataset.up;
      void ghost
        .animate(
          [
            { transform: ghost.style.transform },
            { transform: `translate3d(${String(x)}px, ${String(y)}px, 0)` },
          ],
          { ...SETTLE, fill: "forwards" },
        )
        .finished.then(finish, finish);
    };

    /** After the rail is redrawn: slide what moved, and settle the copy if there is one. */
    const settle = () => {
      const box = scroller.current;
      const change = pending.current;
      pending.current = null;
      if (!change || !box) return;
      const landing = change.land;
      let home: DOMRect | undefined;
      slide(box, change.was, () => {
        if (landing) home = tileOf(box, landing.id)?.getBoundingClientRect();
      });
      if (landing) land(landing, home);
    };

    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
    };

    const end = (commit: boolean) => {
      const s = session.current;
      if (!s) return;
      session.current = null;
      stop();
      const ghost = s.ghost;
      if (!ghost) return;
      cancelAnimationFrame(s.frame);
      document.documentElement.classList.remove("rail-dragging");
      swallowClick();
      busy.current = true;
      const box = scroller.current;
      const to = commit ? s.over : null;
      const landing = { ghost, id: s.id };
      if (box) pending.current = { was: stand(box), land: landing };
      flushSync(() => {
        setInto(null);
        if (to) live.current.onDrop(s.id, to);
        else setSlot(null);
      });
      // A release that changes nothing redraws nothing, so the copy is still to be settled.
      window.setTimeout(() => {
        if (pending.current?.land?.ghost === ghost) settle();
        else if (!box) land(landing, undefined);
      }, 0);
    };
    const release = () => end(true);
    const cancel = () => end(false);
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !session.current?.ghost) return;
      event.preventDefault();
      event.stopPropagation();
      end(false);
    };

    const press = (id: string, event: ReactPointerEvent<HTMLElement>) => {
      // A finger scrolls the rail, and the menu's "Move to" does what a drag does.
      if (event.button !== 0 || event.pointerType === "touch") return;
      if (session.current || busy.current) return;
      session.current = {
        id,
        startX: event.clientX,
        startY: event.clientY,
        x: event.clientX,
        y: event.clientY,
        source: event.currentTarget,
        ghost: null,
        over: null,
        slot: null,
        frame: 0,
      };
      window.addEventListener("pointermove", move);
      window.addEventListener("pointerup", release);
      window.addEventListener("pointercancel", cancel);
      window.addEventListener("keydown", key, true);
      window.addEventListener("blur", cancel);
    };

    return { press, settle };
  }, [scroller]);

  // Runs when the arrangement on screen has changed: the slot moved, or a drop landed.
  useLayoutEffect(() => {
    control.settle();
  }, [shown, control]);

  const dnd = useMemo<Dnd>(
    () => ({ dragging, into, press: control.press }),
    [dragging, into, control],
  );
  return { dnd, shown };
}
