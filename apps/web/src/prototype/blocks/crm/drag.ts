// PROTOTYPE ONLY. Dragging cards between the columns of a board. The card that is held follows the
// pointer, and an empty place in the column shows where it would land. Near an edge the board and
// the column go along. A finger holds a card for a moment first, so that it can still scroll.
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";

import { looksOnly } from "../../nav";
import type { Row } from "./derive";

export type Held = {
  /** The card under the pointer first, then the others that are ticked. */
  rows: Row[];
  from: string;
  height: number;
  width: number;
};
/** The column under the pointer, and the place in it. */
export type Over = { lane: string; index: number };

const HOLD = 260;
const EDGE = 56;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";

export function useCardDrag({
  rowsOf,
  place,
  onDrop,
}: {
  /** The cards that move when this one is dragged. */
  rowsOf: (row: Row) => Row[];
  /** Where a sorted column puts a card. Without an answer it lands where it is dropped. */
  place: (row: Row, lane: string) => number | undefined;
  onDrop: (held: Held, over: Over) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const ghost = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<Held | null>(null);
  const [over, setOver] = useState<Over | null>(null);
  const dragged = useRef(false);
  const now = useRef<{
    press: { row: Row; from: string; card: HTMLElement; x: number; y: number } | null;
    timer: number;
    frame: number;
    x: number;
    y: number;
    dx: number;
    dy: number;
    held: Held | null;
    over: Over | null;
    landing: boolean;
  }>({
    press: null,
    timer: 0,
    frame: 0,
    x: 0,
    y: 0,
    dx: 0,
    dy: 0,
    held: null,
    over: null,
    landing: false,
  });
  const latest = useRef({ rowsOf, place, onDrop });
  useEffect(() => {
    latest.current = { rowsOf, place, onDrop };
  });

  const follow = () => {
    const { x, y, dx, dy } = now.current;
    if (ghost.current)
      ghost.current.style.transform = `translate(${String(x - dx)}px, ${String(y - dy)}px)`;
  };
  useLayoutEffect(follow, [held]);

  const look = useCallback(() => {
    const { x, y, dy, held: holding } = now.current;
    if (!holding) return;
    const lane = document
      .elementsFromPoint(x, y)
      .map((element) => element.closest<HTMLElement>("[data-lane]"))
      .find((element) => element && box.current?.parentElement?.contains(element));
    let next: Over | null = null;
    if (lane?.dataset.lane) {
      const id = lane.dataset.lane;
      const sorted = holding.rows[0] && latest.current.place(holding.rows[0], id);
      const list = lane.querySelector<HTMLElement>("[data-cards]");
      let index = sorted ?? 0;
      if (sorted === undefined && list) {
        const top = y - dy - list.getBoundingClientRect().top + list.scrollTop;
        const gap = list.querySelector<HTMLElement>("[data-gap]");
        // Where the cards would stand without the empty place between them.
        index = [...list.querySelectorAll<HTMLElement>("[data-key]:not([data-held])")].filter(
          (item) => {
            const pushed = gap && item.offsetTop > gap.offsetTop ? gap.offsetHeight + 8 : 0;
            return item.offsetTop - pushed + item.offsetHeight / 2 < top;
          },
        ).length;
      }
      next = { lane: id, index };
    }
    const last = now.current.over;
    if (last?.lane === next?.lane && last?.index === next?.index) return;
    now.current.over = next;
    setOver(next);
  }, []);

  const clear = useCallback(() => {
    const state = now.current;
    window.clearTimeout(state.timer);
    cancelAnimationFrame(state.frame);
    state.press = null;
    state.held = null;
    state.over = null;
    state.landing = false;
    setHeld(null);
    setOver(null);
  }, []);

  /** Let the copy settle in its place, and only then change anything. */
  const land = useCallback(
    (to: Over | null) => {
      const state = now.current;
      const { held: holding } = state;
      if (!holding || state.landing) return;
      state.landing = true;
      cancelAnimationFrame(state.frame);
      const done = () => {
        clear();
        if (to) latest.current.onDrop(holding, to);
      };
      const card = ghost.current;
      const spot = to
        ? (box.current?.querySelector("[data-gap]") ??
          document.querySelector(`[data-lane="${CSS.escape(to.lane)}"][data-end]`))
        : box.current?.querySelector(`[data-key="${CSS.escape(holding.rows[0]?.key ?? "")}"]`);
      if (!card || !spot || calm()) return done();
      const place = spot.getBoundingClientRect();
      const end = spot.hasAttribute("data-end");
      const x = end ? place.left + place.width / 2 - holding.width / 2 : place.left;
      const y = end ? place.top + place.height / 2 - holding.height / 2 : place.top;
      const move = card.animate(
        [
          {},
          {
            transform: `translate(${String(x)}px, ${String(y)}px)${end ? " scale(0.7)" : ""}`,
            ...(end ? { opacity: 0 } : {}),
          },
        ],
        { duration: 170, easing: EASE, fill: "forwards" },
      );
      move.onfinish = done;
      move.oncancel = done;
    },
    [clear],
  );

  /** One step of the board and the column near their edges, for as long as a card is held there. */
  const drift = useCallback(
    function again() {
      const state = now.current;
      if (!state.held || state.landing) return;
      const speed = (near: number) => Math.ceil((Math.min(EDGE, EDGE - near) / EDGE) ** 1.6 * 16);
      const board = box.current;
      if (board) {
        const edge = board.getBoundingClientRect();
        const before = board.scrollLeft;
        if (state.x > edge.right - EDGE) board.scrollLeft += speed(edge.right - state.x);
        else if (state.x < edge.left + EDGE) board.scrollLeft -= speed(state.x - edge.left);
        const list = state.over
          ? board.querySelector<HTMLElement>(
              `[data-lane="${CSS.escape(state.over.lane)}"] [data-cards]`,
            )
          : null;
        let moved = board.scrollLeft !== before;
        if (list) {
          const rect = list.getBoundingClientRect();
          const top = list.scrollTop;
          if (state.y > rect.bottom - EDGE) list.scrollTop += speed(rect.bottom - state.y);
          else if (state.y < rect.top + EDGE / 2) list.scrollTop -= speed(state.y - rect.top);
          moved ||= list.scrollTop !== top;
        }
        if (moved) look();
      }
      state.frame = requestAnimationFrame(again);
    },
    [look],
  );

  const lift = useCallback(() => {
    const state = now.current;
    const { press } = state;
    if (!press || state.held) return;
    const rect = press.card.getBoundingClientRect();
    const holding: Held = {
      rows: latest.current.rowsOf(press.row),
      from: press.from,
      height: rect.height,
      width: rect.width,
    };
    state.dx = press.x - rect.left;
    state.dy = press.y - rect.top;
    state.held = holding;
    dragged.current = true;
    setHeld(holding);
    look();
    state.frame = requestAnimationFrame(drift);
  }, [drift, look]);

  useEffect(() => {
    const state = now.current;
    const move = (event: globalThis.PointerEvent) => {
      if (!state.press || state.landing) return;
      state.x = event.clientX;
      state.y = event.clientY;
      if (!state.held) {
        const far = Math.hypot(state.x - state.press.x, state.y - state.press.y);
        if (event.pointerType === "touch") {
          // It scrolls, so nothing is picked up.
          if (far > 8) clear();
          return;
        }
        if (far < 5) return;
        lift();
      }
      follow();
      look();
    };
    const up = () => (state.held ? land(state.over) : clear());
    const cancel = () => (state.held ? land(null) : clear());
    const key = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !state.held) return;
      event.preventDefault();
      event.stopPropagation();
      land(null);
    };
    // A finger that holds a card moves the card and not the page.
    const touch = (event: TouchEvent) => state.held && event.preventDefault();
    const menu = (event: Event) => state.held && event.preventDefault();
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
    window.addEventListener("touchmove", touch, { passive: false });
    window.addEventListener("contextmenu", menu, true);
    return () => {
      clear();
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("touchmove", touch);
      window.removeEventListener("contextmenu", menu, true);
    };
  }, [clear, land, lift, look]);

  const onPointerDown = (event: PointerEvent<HTMLElement>, row: Row, from: string) => {
    if (looksOnly()) return;
    dragged.current = false;
    if (event.button !== 0 || now.current.held) return;
    if ((event.target as HTMLElement).closest("button, a, input, textarea, [role=menu]")) return;
    const { clientX: x, clientY: y, currentTarget: card } = event;
    now.current.press = { row, from, card, x, y };
    now.current.x = x;
    now.current.y = y;
    if (event.pointerType === "touch") now.current.timer = window.setTimeout(lift, HOLD);
  };

  return {
    box,
    ghost,
    held,
    over,
    onPointerDown,
    /** Whether the press that just ended was a drag, which opens nothing. */
    wasDrag: () => dragged.current,
  };
}

/** Cards that make room glide to their new place, while one is dragged or was just moved. */
export function useGlide(on: boolean) {
  const seen = useRef(new Map<string, { lane: string; top: number }>());
  return (board: HTMLElement | null) => {
    if (!board) return;
    const next = new Map<string, { lane: string; top: number }>();
    for (const item of board.querySelectorAll<HTMLElement>("[data-key]:not([data-held])")) {
      const key = item.dataset.key ?? "";
      const lane = item.closest<HTMLElement>("[data-lane]")?.dataset.lane ?? "";
      const top = item.offsetTop;
      const last = seen.current.get(key);
      next.set(key, { lane, top });
      if (on && last && last.lane === lane && last.top !== top && !calm())
        item.animate(
          [{ transform: `translateY(${String(last.top - top)}px)` }, { transform: "none" }],
          { duration: 160, easing: EASE },
        );
    }
    seen.current = next;
  };
}
