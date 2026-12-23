import {
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as Press,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import type { Drop } from "@/sync/layout";

/** How far a press travels before it is a drag and not a click. */
const SLOP = 5;
/** How close to the top or the foot of the rail the pointer starts to scroll it. */
const EDGE = 44;
/** How far beside the rail the pointer may be. */
const REACH = { left: 24, right: 56, y: 24 };
const SETTLE = { duration: 180, easing: "cubic-bezier(0.23, 1, 0.32, 1)" };
const SLIDE = "rail-slide";

type Session = {
  id: string;
  pointer: number;
  source: HTMLElement;
  from: { x: number; y: number };
  at: { x: number; y: number };
  /** Once the press has become a drag: the copy under the pointer, and the line in a gap. */
  lifted?: { ghost: HTMLElement; line: HTMLElement; frame: number };
  /** What a release would do now. */
  drop?: Drop | undefined;
  /** Where the line is, from the top of the window. */
  y?: number | undefined;
};
/** What a release would do, and how to show it: a line at a height, or a lit folder. */
type Aim = { drop: Drop; line?: number; tray?: string };
export type Dragged = { id: string; into?: string | undefined; tray?: string | undefined };

const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const px = (value: number) => `${String(value)}px`;
const shift = (x: number, y: number) => `translate3d(${px(x)}, ${px(y)}, 0)`;
const markOf = (tile: HTMLElement) => tile.querySelector<HTMLElement>(".rail-mark") ?? tile;
export const tileIn = (box: HTMLElement | null, id: string) =>
  box?.querySelector<HTMLElement>(`[data-drag="${CSS.escape(id)}"]`) ?? undefined;
const inSlots = (box: HTMLElement | null) => [
  ...(box?.querySelectorAll<HTMLElement>("[data-flip]") ?? []),
];

/** The space between two tiles, which depends on the look. The line sits in the middle of it. */
const gapIn = (box: HTMLElement) => Number.parseFloat(getComputedStyle(box).rowGap);

/** What a release would do with the pointer where it is. Nothing away from the rail. */
function target({ id: dragged, source, at }: Session, box: HTMLElement): Aim | undefined {
  const view = box.getBoundingClientRect();
  if (at.x < view.left - REACH.left || at.x > view.right + REACH.right) return undefined;
  if (at.y < view.top - REACH.y || at.y > view.bottom + REACH.y) return undefined;
  const isFolder = source.dataset.drag === dragged && source.hasAttribute("aria-expanded");
  const tiles = [...box.querySelectorAll<HTMLElement>("[data-drag]")].map((tile) => {
    const rect = tile.getBoundingClientRect();
    return { tile, rect, away: Math.max(rect.top - at.y, at.y - rect.bottom, 0) };
  });
  if (!tiles.length) return undefined;
  const { tile, rect } = tiles.reduce((best, next) => (next.away < best.away ? next : best));
  const id = tile.dataset.drag!;
  const share = (at.y - rect.top) / rect.height;
  const gap = gapIn(box);
  const beside = (before: boolean, id: string, { top, bottom }: DOMRect): Aim => ({
    drop: { target: id, zone: before ? "before" : "after" },
    line: before ? top - gap / 2 : bottom + gap / 2,
  });

  const open = tile.closest<HTMLElement>("[data-folder]");
  if (!open) {
    if (!isFolder && share > 0.28 && share < 0.72) return { drop: { target: id, zone: "into" } };
    return beside(share < 0.5, id, rect);
  }
  const folder = open.dataset.folder!;
  const edge = open.getBoundingClientRect();
  // A folder goes beside another one, and so does a block held past its foot.
  if (isFolder) return beside(at.y < (edge.top + edge.bottom) / 2, folder, edge);
  if (at.y > edge.bottom) return beside(false, folder, edge);
  // The top edge of the folder's own tile is the place above it. The rest is the folder.
  if (id === folder)
    return share < 0.28
      ? beside(true, folder, edge)
      : { drop: { target: folder, zone: "into" }, tray: folder };
  const aim = beside(share < 0.5, id, rect);
  // After the last block the line keeps inside the tray.
  const last = [...open.querySelectorAll("[data-drag]")].at(-1) === tile;
  return { ...aim, tray: folder, ...(last && share >= 0.5 && { line: rect.bottom + 2 }) };
}

/** Start everything that changed place from where it stood, and let it slide home. */
function slide(parts: HTMLElement[], was: Map<string, DOMRect>) {
  if (calm()) return;
  const moves = new Map<Element, { x: number; y: number }>();
  for (const part of parts) {
    const old = was.get(part.dataset.flip!);
    const now = part.getBoundingClientRect();
    if (old) moves.set(part, { x: old.left - now.left, y: old.top - now.top });
  }
  for (const [part, move] of moves) {
    // A block in a folder already travels with its tray.
    const carried = moves.get(part.parentElement!.closest("[data-flip]")!);
    const x = move.x - (carried?.x ?? 0);
    const y = move.y - (carried?.y ?? 0);
    if (Math.abs(x) < 0.5 && Math.abs(y) < 0.5) continue;
    part.animate([{ transform: shift(x, y) }, { transform: "none" }], { ...SETTLE, id: SLIDE });
  }
}

/**
 * The click that follows a drag belongs to the drag, not to what is under the pointer.
 * After Escape the button may stay down for long, so this lasts until the next press.
 */
function swallowClick() {
  const done = new AbortController();
  const options = { capture: true, signal: done.signal };
  const stop = (event: MouseEvent) => {
    // One from the keyboard is a press of its own.
    if (event.detail === 0) return;
    event.stopPropagation();
    event.preventDefault();
    done.abort();
  };
  window.addEventListener("click", stop, options);
  window.addEventListener("pointerdown", () => done.abort(), options);
}

function lift({ source }: Session, box: HTMLElement) {
  const mark = markOf(source);
  const rect = mark.getBoundingClientRect();
  const ghost = document.createElement("div");
  ghost.className = "rail-ghost";
  const { left, top, width, height } = rect;
  Object.assign(ghost.style, {
    ...{ left: px(left), top: px(top), width: px(width), height: px(height) },
  });
  ghost.append(mark.cloneNode(true));
  const line = document.createElement("div");
  line.className = "rail-line";
  const view = box.getBoundingClientRect();
  // Wider than a tile, so that it shows on both sides of the copy.
  const gap = gapIn(box);
  Object.assign(line.style, { left: px(view.left + gap), width: px(view.width - gap * 2) });
  for (const part of [line, ghost]) part.setAttribute("aria-hidden", "true");
  document.body.append(line, ghost);
  // One frame at rest, so that lifting is a movement and not a state.
  requestAnimationFrame(() => (ghost.dataset.up = ""));
  document.documentElement.classList.add("rail-dragging");
  return { ghost, line, frame: 0 };
}

type Rail = {
  /** What scrolls, and holds every tile. */
  scroller: RefObject<HTMLElement | null>;
  /** The arrangement on screen. */
  rail: unknown;
  /** The folders that are open. What is in the others has no tile. */
  open: string[];
  /** Whether a drop would change anything. One that would not shows no line. */
  moves: (dragged: string, to: Drop) => boolean;
  drop: (dragged: string, to: Drop) => void;
};

function createDrag(now: () => Rail, show: (dragged: Dragged | undefined) => void) {
  let session: Session | undefined;
  /** Until the copy has settled after a drag. */
  let busy = false;
  let forget: (() => void) | undefined;
  /** After a release that changes the rail: where all stood, and the copy to settle. */
  let landing: { was: Map<string, DOMRect>; land: () => void } | undefined;
  const boxNow = () => now().scroller.current;

  function aim(s: Session, scrolling = false) {
    const box = boxNow();
    if (!box || !s.lifted) return;
    const found = target(s, box);
    const next = found && now().moves(s.id, found.drop) ? found : undefined;
    const moved = next?.drop.target !== s.drop?.target || next?.drop.zone !== s.drop?.zone;
    s.drop = next?.drop;
    if (moved)
      show({
        id: s.id,
        into: next?.drop.zone === "into" && !next.tray ? next.drop.target : undefined,
        tray: next?.tray,
      });
    const { top, bottom } = box.getBoundingClientRect();
    const at = next?.line;
    const y = at !== undefined && at >= top && at <= bottom ? at : undefined;
    const { line } = s.lifted;
    // It glides from gap to gap, but keeps exact step with a rail that scrolls under it.
    line.toggleAttribute("data-glide", moved && !scrolling && s.y !== undefined);
    line.toggleAttribute("data-on", y !== undefined);
    if (y !== undefined) line.style.transform = shift(0, y);
    s.y = y;
  }

  /** Near its top or foot the rail scrolls under the pointer. */
  function scroll(s: Session) {
    const box = boxNow();
    if (session !== s || !s.lifted) return;
    if (box) {
      const view = box.getBoundingClientRect();
      const up = view.top + EDGE - s.at.y;
      const down = s.at.y - (view.bottom - EDGE);
      const near = s.at.x > view.left - REACH.left && s.at.x < view.right + REACH.right;
      const before = box.scrollTop;
      if (near && up > 0) box.scrollTop -= Math.min(10, up / 4);
      else if (near && down > 0) box.scrollTop += Math.min(10, down / 4);
      if (box.scrollTop !== before) aim(s, true);
    }
    s.lifted.frame = requestAnimationFrame(() => scroll(s));
  }

  function move(s: Session, event: PointerEvent) {
    if (event.pointerId !== s.pointer) return;
    // The button came up where this window did not hear of it.
    if (!(event.buttons & 1)) return end(false);
    s.at = { x: event.clientX, y: event.clientY };
    const x = s.at.x - s.from.x;
    const y = s.at.y - s.from.y;
    if (!s.lifted) {
      const box = boxNow();
      if (Math.hypot(x, y) < SLOP || !box) return;
      s.lifted = lift(s, box);
      show({ id: s.id });
      scroll(s);
    }
    s.lifted.ghost.style.transform = shift(x, y);
    aim(s);
  }

  /** Stop listening, and hand over what is left of the drag. */
  function stop() {
    const s = session;
    session = undefined;
    forget?.();
    if (!s?.lifted) return undefined;
    cancelAnimationFrame(s.lifted.frame);
    document.documentElement.classList.remove("rail-dragging");
    return { ...s, lifted: s.lifted };
  }
  function end(commit: boolean) {
    const s = stop();
    if (!s) return;
    const { id, lifted } = s;
    const { ghost, line } = lifted;
    swallowClick();
    busy = true;
    line.removeAttribute("data-on");
    const parts = inSlots(boxNow());
    const was = new Map(parts.map((p) => [p.dataset.flip!, p.getBoundingClientRect()]));

    /** Send the copy to its tile. The tile takes over in the very frame the copy goes. */
    function land() {
      const tile = tileIn(boxNow(), id);
      const home = tile && markOf(tile).getBoundingClientRect();
      const finish = () => {
        busy = false;
        show(undefined);
        ghost.remove();
        line.remove();
      };
      if (!home || calm()) return finish();
      delete ghost.dataset.up;
      const x = home.left - Number.parseFloat(ghost.style.left);
      const y = home.top - Number.parseFloat(ghost.style.top);
      const way = [{ transform: ghost.style.transform }, { transform: shift(x, y) }];
      void ghost
        .animate(way, { ...SETTLE, fill: "forwards" })
        .finished.finally(() => flushSync(finish));
    }
    show({ id });
    if (!commit || !s.drop) return land();
    const next = { was, land };
    landing = next;
    now().drop(id, s.drop);
    // By now there may have been nothing left to do.
    setTimeout(() => {
      if (landing !== next) return;
      landing = undefined;
      land();
    }, 200);
  }

  function press(id: string, event: Press<HTMLElement>) {
    if (event.button !== 0 || event.pointerType === "touch" || session || busy) return;
    const at = { x: event.clientX, y: event.clientY };
    const s: Session = {
      ...{ id, at, from: at, pointer: event.pointerId, source: event.currentTarget },
    };
    session = s;
    const listening = new AbortController();
    const { signal } = listening;
    forget = () => listening.abort();
    const finish = (commit: boolean) => (event: PointerEvent) => {
      if (event.pointerId === s.pointer) end(commit);
    };
    window.addEventListener("pointermove", (event) => move(s, event), { signal });
    window.addEventListener("pointerup", finish(true), { signal });
    window.addEventListener("pointercancel", finish(false), { signal });
    window.addEventListener("blur", () => end(false), { signal });
    boxNow()?.addEventListener("scroll", () => aim(s, true), { signal, passive: true });
    window.addEventListener(
      "keydown",
      (event) => {
        if (event.key !== "Escape" || !s.lifted) return;
        event.preventDefault();
        event.stopPropagation();
        end(false);
      },
      { signal, capture: true },
    );
  }
  /** Other tiles are there now. Without the one that is dragged there is no drag. */
  function look() {
    if (!session?.lifted) return;
    if (tileIn(boxNow(), session.id)) aim(session);
    // Someone removed it, or it is in a folder that is closed here.
    else end(false);
  }
  return {
    press,
    look,
    /** The rail changed, by a drop or from elsewhere while something is dragged. */
    changed() {
      const box = boxNow();
      look();
      const change = landing;
      landing = undefined;
      if (!change) return;
      const parts = inSlots(box);
      for (const part of parts)
        for (const running of part.getAnimations()) if (running.id === SLIDE) running.cancel();
      // Everything is at rest now, which is the moment to see where it ends up.
      change.land();
      slide(parts, change.was);
    },
    leave() {
      const s = stop();
      s?.lifted.ghost.remove();
      s?.lifted.line.remove();
    },
  };
}

/**
 * Dragging in the rail, by pointer. The rail holds still. A copy of the tile follows
 * the pointer, a line shows the gap it would land in, or a ring the tile it would
 * join, and a release changes the rail once. Anything else that ends it changes
 * nothing. A finger scrolls the rail instead. The Move to menu does all of this too.
 */
export function useRailDrag(props: Rail) {
  const { rail } = props;
  const [dragged, setDragged] = useState<Dragged>();
  const latest = useRef(props);
  const drag = useRef<ReturnType<typeof createDrag>>(undefined);
  useLayoutEffect(() => {
    latest.current = props;
  });
  useLayoutEffect(() => {
    drag.current = createDrag(() => latest.current, setDragged);
    return () => drag.current?.leave();
  }, []);
  // State that a layout effect sets is on screen in the same frame as what caused it.
  useLayoutEffect(() => {
    drag.current?.changed();
  }, [rail]);
  const open = props.open.join();
  useLayoutEffect(() => {
    drag.current?.look();
  }, [open]);
  return {
    dragged,
    press: (id: string, event: Press<HTMLElement>) => drag.current?.press(id, event),
  };
}
