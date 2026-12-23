// PROTOTYPE ONLY. Dragging in the rail, by pointer.
//
// The rail stays as it is while a tile is dragged, the way Discord's does. A press that travels a
// few pixels lifts a copy of the tile, which follows the pointer, and the tile itself dims in its
// place. One line in the gap between two tiles marks where the tile would land. Over the middle of
// a tile it may join, that tile takes a ring instead, and over an open folder its tray does. On
// release the tiles change place once and the copy settles into its new slot. Let go away from
// the rail, or press Escape, and the copy returns to where it came from.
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
/** A measure of the rail's size, in px. They are tokens in theme.css, section 6b. */
const measure = (name: "gap" | "tray" | "line-in") =>
  Number.parseFloat(
    getComputedStyle(document.documentElement).getPropertyValue(`--rail-${name}`),
  ) || 0;
const SETTLE = { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const SLIDE = "rail-slide";

type Dnd = {
  dragging: string | null;
  /** The tile the dragged one would join, if it is over one. */
  into: string | null;
  /** The open folder the dragged tile would land in. */
  tray: string | null;
  press: (id: string, event: ReactPointerEvent<HTMLElement>) => void;
};
const DndContext = createContext<Dnd>({
  dragging: null,
  into: null,
  tray: null,
  press: () => undefined,
});
export const DndProvider = DndContext.Provider;

/** Whether anything in the rail is being dragged. */
export function useDragging(): boolean {
  return useContext(DndContext).dragging !== null;
}

/** Whether the dragged tile would land in this open folder. */
export function useReceiving(folder: string): boolean {
  return useContext(DndContext).tray === folder;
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
  /**
   * The line that marks where the tile would land. Like the copy it is drawn straight onto the
   * window, so it keeps exact step with a rail that scrolls under it and the list's faded edges
   * do not fade it.
   */
  mark: HTMLElement | null;
  /** What a release would do now. */
  over: Drop | null;
  /** How far down the window the line is drawn now, if it is. */
  line: number | null;
  /** Half the space between two tiles, where the line sits, and how far a tray stands out. */
  half: number;
  trayPad: number;
  frame: number;
};
/** What a release would do, and how it is shown: a line at a height, or a lit folder tray. */
type Aim = { drop: Drop; line: number | null; tray: string | null };
type Landing = { ghost: HTMLElement; mark: HTMLElement | null; id: string };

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
 * The rail's drag. Nothing in the rail moves until a tile is dropped: give this the arrangement
 * on screen, so it can slide the tiles to their new places when a drop changes it.
 */
export function useRailDrag({
  scroller,
  entries,
  moves,
  onDrop,
}: {
  /** The element that scrolls and holds every tile. */
  scroller: RefObject<HTMLDivElement | null>;
  /** The arrangement on screen. */
  entries: unknown;
  /** Whether a drop there would change the arrangement. A drop that would not shows no mark. */
  moves: (dragged: string, to: Drop) => boolean;
  onDrop: (dragged: string, to: Drop) => void;
}): Dnd {
  const [dragging, setDragging] = useState<string | null>(null);
  const [into, setInto] = useState<string | null>(null);
  const [tray, setTray] = useState<string | null>(null);
  const session = useRef<Session | null>(null);
  /** Set just before the rail is rearranged: where things stood, and a copy to settle after. */
  const pending = useRef<{ was: Map<string, DOMRect>; land: Landing } | null>(null);
  const busy = useRef(false);
  const live = useRef({ moves, onDrop });
  useLayoutEffect(() => {
    live.current = { moves, onDrop };
  }, [moves, onDrop]);

  const control = useMemo(() => {
    /** What a release would do with the pointer where it is, and how to show it. */
    const target = (s: Session): Aim | null => {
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
      const rect = best.box;
      const at = (s.y - rect.top) / rect.height;
      const above = (edge: number) => edge - s.half;
      const below = (edge: number) => edge + s.half;

      const open = best.tile.closest<HTMLElement>("[data-folder]");
      if (open) {
        const home = open.dataset.folder ?? "";
        if (home === s.id) return null;
        const edge = open.getBoundingClientRect();
        // A folder goes beside another folder, and so does a block held past a folder's foot.
        if (folder || s.y > edge.bottom) {
          const before = folder && s.y < (edge.top + edge.bottom) / 2;
          return {
            drop: { target: home, zone: before ? "before" : "after" },
            line: before ? above(edge.top) : below(edge.bottom),
            tray: null,
          };
        }
        // The folder's own tile: its top edge is the place above the folder, the rest of it is
        // the folder.
        if (id === home)
          return at < 0.28
            ? { drop: { target: home, zone: "before" }, line: above(edge.top), tray: null }
            : { drop: { target: home, zone: "into" }, line: null, tray: home };
        if (id === s.id) return null;
        if (at < 0.5)
          return { drop: { target: id, zone: "before" }, line: above(rect.top), tray: home };
        // After the last block the line keeps inside the tray.
        const last = [...open.querySelectorAll("[data-drag]")].at(-1) === best.tile;
        return {
          drop: { target: id, zone: "after" },
          line: last ? rect.bottom + s.trayPad / 2 : below(rect.bottom),
          tray: home,
        };
      }

      if (id === s.id) return null;
      if (best.tile.dataset.into !== undefined && !folder && at > 0.28 && at < 0.72)
        return { drop: { target: id, zone: "into" }, line: null, tray: null };
      return at < 0.5
        ? { drop: { target: id, zone: "before" }, line: above(rect.top), tray: null }
        : { drop: { target: id, zone: "after" }, line: below(rect.bottom), tray: null };
    };

    /** Work out what a release would do and show it. `scrolling` is the rail moving, not the pointer. */
    const aim = (s: Session, scrolling = false) => {
      const box = scroller.current;
      let next = target(s);
      if (next && !live.current.moves(s.id, next.drop)) next = null;
      const drop = next?.drop ?? null;
      const moved = !sameDrop(drop, s.over);
      s.over = drop;
      if (moved) {
        setInto(next?.drop.zone === "into" && next.tray === null ? next.drop.target : null);
        setTray(next?.tray ?? null);
      }
      // A line that would fall outside the list's window is not drawn.
      const view = box?.getBoundingClientRect();
      const y =
        view && next?.line != null && next.line >= view.top && next.line <= view.bottom
          ? next.line
          : null;
      const mark = s.mark;
      if (!mark || y === s.line) return;
      // It glides from one gap to the next. It does not glide in from nowhere, and it keeps
      // exact step with a rail that scrolls under it.
      mark.toggleAttribute("data-glide", moved && !scrolling && s.line !== null && y !== null);
      mark.toggleAttribute("data-on", y !== null);
      if (y !== null) mark.style.transform = `translate3d(0, ${String(y)}px, 0)`;
      s.line = y;
    };

    const follow = (s: Session) => {
      if (!s.ghost) return;
      s.ghost.style.transform = `translate3d(${String(s.x - s.startX)}px, ${String(s.y - s.startY)}px, 0)`;
    };
    const scrolled = () => {
      if (session.current?.ghost) aim(session.current, true);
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
      const mark = document.createElement("div");
      mark.className = "rail-line";
      mark.setAttribute("aria-hidden", "true");
      const view = scroller.current?.getBoundingClientRect();
      const inset = measure("line-in");
      if (view)
        Object.assign(mark.style, {
          left: `${String(view.left + inset)}px`,
          width: `${String(view.width - inset * 2)}px`,
        });
      document.body.append(mark, ghost);
      s.ghost = ghost;
      s.mark = mark;
      // One frame at rest, so the lift is a movement and not a state.
      requestAnimationFrame(() => {
        ghost.dataset.up = "";
      });
      document.documentElement.classList.add("rail-dragging");
      scroller.current?.addEventListener("scroll", scrolled, { passive: true });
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
            if (box.scrollTop !== before) aim(s, true);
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

    /** Send the copy to `home`, where its tile rests, then let the tile take over. */
    const land = ({ ghost, mark }: Landing, home: DOMRect | undefined) => {
      const done = () => {
        setDragging(null);
        busy.current = false;
      };
      const clear = () => {
        ghost.remove();
        mark?.remove();
      };
      if (!home || calm()) {
        done();
        clear();
        return;
      }
      const finish = () => {
        // In one step, so the tile is whole again in the frame the copy goes.
        flushSync(done);
        clear();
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

    /** After a release: slide what changed place, and settle the copy on its tile. */
    const settle = () => {
      const box = scroller.current;
      const change = pending.current;
      pending.current = null;
      if (!change) return;
      let home: DOMRect | undefined;
      if (box)
        slide(box, change.was, () => {
          home = tileOf(box, change.land.id)?.getBoundingClientRect();
        });
      land(change.land, home);
    };

    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", release);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
      scroller.current?.removeEventListener("scroll", scrolled);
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
      // The line fades where it is while the copy settles.
      s.mark?.removeAttribute("data-on");
      pending.current = {
        was: box ? stand(box) : new Map(),
        land: { ghost, mark: s.mark, id: s.id },
      };
      flushSync(() => {
        setInto(null);
        setTray(null);
        if (to) live.current.onDrop(s.id, to);
      });
      // A release that changes nothing redraws nothing, so the copy is still to be settled.
      window.setTimeout(() => {
        if (pending.current?.land.ghost === ghost) settle();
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
        mark: null,
        over: null,
        line: null,
        half: measure("gap") / 2,
        trayPad: measure("tray"),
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

  // Runs when a drop has changed the arrangement on screen.
  useLayoutEffect(() => {
    control.settle();
  }, [entries, control]);

  return useMemo<Dnd>(
    () => ({ dragging, into, tray, press: control.press }),
    [dragging, into, tray, control],
  );
}
