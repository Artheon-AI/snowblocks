import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as Press,
  type RefObject,
} from "react";

import { GAP } from "./heights";

export type Held = {
  /** The card under the pointer first, then the others that are ticked. */
  ids: string[];
  /** The column in which it was. */
  from: string;
  height: number;
  width: number;
};
/** The column under the pointer, and the place between its other cards. A folded one has none. */
export type Over = { stage: string; index?: number | undefined };

/** A finger rests so long on a card before it lifts, because it can also scroll. */
const HOLD = 260;
/** So far a finger may move meanwhile, and so far a mouse has to move. */
const SLIPS = 8;
const LIFTS = 5;
/** So close to an edge the board and the column go along. */
const EDGE = 56;
const EASE = "cubic-bezier(0.23, 1, 0.32, 1)";
/** What is pressed by itself and lifts no card. */
const PRESSED = "button, a, input, textarea, [role=menu], [role=checkbox], [data-pressed-alone]";
const isCalm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const speed = (near: number) => Math.ceil((Math.min(EDGE, EDGE - near) / EDGE) ** 1.6 * 16);

/** Take the board and the column with the pointer near their edges. Says whether there was more. */
function goAlong(board: HTMLElement, { x, y, over }: Pick<State, "x" | "y" | "over">) {
  const edge = board.getBoundingClientRect();
  const list =
    over && board.querySelector<HTMLElement>(`[data-stage="${CSS.escape(over.stage)}"] > ul`);
  const before = [board.scrollLeft, list?.scrollTop];
  if (x > edge.right - EDGE) board.scrollBy({ left: speed(edge.right - x) });
  else if (x < edge.left + EDGE) board.scrollBy({ left: -speed(x - edge.left) });
  if (list) {
    const { top, bottom } = list.getBoundingClientRect();
    if (y > bottom - EDGE) list.scrollBy({ top: speed(bottom - y) });
    else if (y < top + EDGE / 2) list.scrollBy({ top: -speed(y - top) });
  }
  return board.scrollLeft !== before[0] || list?.scrollTop !== before[1];
}

type State = {
  press?: { id: string; from: string; card: HTMLElement; x: number; y: number } | undefined;
  pointer?: number | undefined;
  isTouch: boolean;
  timer?: ReturnType<typeof setTimeout>;
  frame: number;
  x: number;
  y: number;
  /** Where in the card it is held. */
  dx: number;
  dy: number;
  held?: Held | undefined;
  over?: Over | undefined;
  isLanding: boolean;
  /** The press ended a drag, so it opens nothing. */
  wasHeld: boolean;
};

/**
 * Dragging a card between the columns of a board. A copy of it follows the pointer, and an empty
 * place shows where it would land. Near an edge the board and the column go along.
 */
export function useDrag({
  box,
  around,
  cardsOf,
  placeAt,
  lifted,
  drop,
}: {
  box: RefObject<HTMLElement | null>;
  /** The board with what lies over it while a card is held. */
  around: RefObject<HTMLElement | null>;
  /** The cards that move when this one is dragged. None if somebody only looks. */
  cardsOf: (id: string) => string[];
  /** Where these would land in this column, with the upper edge of the first one there. */
  placeAt: (held: Held, stage: string, top: number) => Over | undefined;
  /** The place changes, and before it the cards still stand where they stood. */
  lifted: { before: () => void; changed: (isHeld: boolean) => void };
  /** They let go here, and see the card settled in its place. */
  drop: (held: Held, over: Over) => void;
}) {
  const ghost = useRef<HTMLDivElement>(null);
  const [held, setHeld] = useState<Held>();
  const [over, setOver] = useState<Over>();
  const now = useRef<State>({
    ...{ isTouch: false, frame: 0, x: 0, y: 0, dx: 0, dy: 0, isLanding: false, wasHeld: false },
  });
  const latest = useRef({ cardsOf, placeAt, lifted, drop });
  useLayoutEffect(() => void (latest.current = { cardsOf, placeAt, lifted, drop }));

  const follow = () => {
    const { x, y, dx, dy } = now.current;
    if (ghost.current)
      ghost.current.style.transform = `translate(${String(x - dx)}px, ${String(y - dy)}px)`;
  };
  useLayoutEffect(follow, [held]);

  /** See which place is under the pointer. */
  const look = useCallback(() => {
    const { x, y, dy, held: holding, over: last, isLanding } = now.current;
    if (!holding || isLanding) return;
    const stage = document
      .elementsFromPoint(x, y)
      .map((element) => element.closest<HTMLElement>("[data-stage]"))
      .find((element) => element && around.current?.contains(element))?.dataset["stage"];
    const next = stage && latest.current.placeAt(holding, stage, y - dy);
    if (next ? next.stage === last?.stage && next.index === last.index : !last) return;
    latest.current.lifted.before();
    now.current.over = next || undefined;
    setOver(next || undefined);
  }, [around]);

  const clear = useCallback(() => {
    const state = now.current;
    clearTimeout(state.timer);
    cancelAnimationFrame(state.frame);
    const wasHeld = !!state.held;
    Object.assign(state, { press: undefined, held: undefined, over: undefined, isLanding: false });
    if (!wasHeld) return;
    latest.current.lifted.before();
    setHeld(undefined);
    setOver(undefined);
    latest.current.lifted.changed(false);
  }, []);

  /** Let the copy settle, and only then change anything. Without a place it goes back. */
  const land = useCallback(
    (to: Over | undefined) => {
      const state = now.current;
      const { held: holding } = state;
      if (!holding || state.isLanding) return;
      state.isLanding = true;
      cancelAnimationFrame(state.frame);
      if (!to) {
        latest.current.lifted.before();
        setOver(undefined);
      }
      const done = () => {
        // A page that goes away has nothing to settle any more.
        if (state.held !== holding) return;
        clear();
        if (to) latest.current.drop(holding, to);
      };
      const card = ghost.current;
      const find = (what: string) => around.current?.querySelector<HTMLElement>(what);
      const goal = to && `[data-stage="${CSS.escape(to.stage)}"]`;
      const spot = to
        ? (find("[data-gap]") ?? find(`[data-low] ${goal!}`) ?? find(goal!))
        : find("[data-held]");
      if (!card || !spot || isCalm()) return done();
      const place = spot.getBoundingClientRect();
      const isFold = spot.hasAttribute("data-stage");
      const x = isFold ? place.left + place.width / 2 - holding.width / 2 : place.left;
      const y = isFold ? place.top + place.height / 2 - holding.height / 2 : place.top;
      const transform = `translate(${String(x)}px, ${String(y)}px)${isFold ? " scale(0.7)" : ""}`;
      const move = card.animate([{}, { transform, ...(isFold && { opacity: 0 }) }], {
        ...{ duration: 170, easing: EASE, fill: "forwards" },
      });
      move.onfinish = done;
      move.oncancel = done;
    },
    [around, clear],
  );

  /** One step of the board and of the column near their edges, for as long as a card is held there. */
  const drift = useCallback(
    function again() {
      const state = now.current;
      const board = box.current;
      if (!state.held || state.isLanding || !board) return;
      if (goAlong(board, state)) look();
      state.frame = requestAnimationFrame(again);
    },
    [box, look],
  );

  const lift = useCallback(() => {
    const state = now.current;
    const { press } = state;
    if (!press || state.held) return;
    const ids = latest.current.cardsOf(press.id);
    if (!ids.length) return clear();
    const rect = press.card.getBoundingClientRect();
    const holding: Held = { ids, from: press.from, height: rect.height, width: rect.width };
    state.dx = press.x - rect.left;
    state.dy = press.y - rect.top;
    state.held = holding;
    state.wasHeld = true;
    latest.current.lifted.before();
    latest.current.lifted.changed(true);
    setHeld(holding);
    look();
    state.frame = requestAnimationFrame(drift);
  }, [clear, drift, look]);

  useEffect(() => {
    const state = now.current;
    const board = box.current!;
    const isOther = (event: PointerEvent) => !state.press || event.pointerId !== state.pointer;
    const move = (event: PointerEvent) => {
      if (isOther(event) || state.isLanding) return;
      // The button was let go where the page heard nothing of it.
      if (!state.isTouch && !event.buttons) return state.held ? land(undefined) : clear();
      state.x = event.clientX;
      state.y = event.clientY;
      if (!state.held) {
        const far = Math.hypot(state.x - state.press!.x, state.y - state.press!.y);
        if (state.isTouch) {
          // It scrolls, so nothing is lifted.
          if (far > SLIPS) clear();
          return;
        }
        if (far < LIFTS) return;
        lift();
      }
      follow();
      look();
    };
    const down = () => (state.wasHeld = false);
    const up = (event: PointerEvent) => {
      // The click comes right after it.
      setTimeout(down);
      if (isOther(event)) return;
      if (state.held) land(state.over);
      else clear();
    };
    const cancel = (event: PointerEvent) => {
      if (isOther(event)) return;
      if (state.held) land(undefined);
      else clear();
    };
    /** While a card is held the keys are for nothing else. */
    const key = (event: KeyboardEvent) => {
      if (!state.held) return;
      event.stopPropagation();
      event.preventDefault();
      if (event.key === "Escape") land(undefined);
    };
    // A finger that holds a card moves the card and not the page.
    const touch = (event: TouchEvent) => state.held && event.preventDefault();
    const menu = (event: Event) => {
      if (state.held || (state.press && state.isTouch)) {
        event.preventDefault();
        event.stopPropagation();
      } else clear();
    };
    const click = (event: Event) => {
      if (!state.wasHeld) return;
      event.preventDefault();
      event.stopPropagation();
    };
    const isPart = { capture: true };
    window.addEventListener("pointerdown", down, isPart);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, isPart);
    window.addEventListener("touchmove", touch, { passive: false });
    window.addEventListener("contextmenu", menu, isPart);
    window.addEventListener("click", click, isPart);
    // Also with the wheel.
    board.addEventListener("scroll", look, isPart);
    return () => {
      clear();
      window.removeEventListener("pointerdown", down, isPart);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, isPart);
      window.removeEventListener("touchmove", touch);
      window.removeEventListener("contextmenu", menu, isPart);
      window.removeEventListener("click", click, isPart);
      board.removeEventListener("scroll", look, isPart);
    };
  }, [box, clear, land, lift, look]);

  const press = useCallback(
    (event: Press<HTMLElement>, id: string) => {
      const state = now.current;
      if (event.button !== 0 || state.held || state.press) return;
      if ((event.target as HTMLElement).closest(PRESSED)) return;
      const { clientX: x, clientY: y, currentTarget: card } = event;
      const from = card.closest<HTMLElement>("[data-stage]")?.dataset["stage"];
      if (!from) return;
      const isTouch = event.pointerType === "touch";
      Object.assign(state, { press: { id, from, card, x, y }, x, y, isTouch, wasHeld: false });
      state.pointer = event.pointerId;
      if (isTouch) state.timer = setTimeout(lift, HOLD);
    },
    [lift],
  );
  return { ghost, held, over, press };
}

/**
 * Before which of the drawn cards something lands whose upper edge is here: before the first one of
 * which more than a half lies below it. As if the empty place between them was not there.
 */
export function rowAt(list: HTMLElement, top: number, count: number) {
  const cards = [...list.querySelectorAll<HTMLElement>("[data-id]:not([data-apart])")];
  const height = top - list.getBoundingClientRect().top + list.scrollTop;
  const next = cards.find((card) => middleOf(card) - gapOver(card) >= height);
  if (next) return Number(next.dataset["row"]);
  const last = cards.at(-1);
  return last ? Number(last.dataset["row"]) + 1 : count;
}
const middleOf = (card: HTMLElement) => card.offsetTop + card.offsetHeight / 2;
/** How much the empty place moves this card down. */
export function gapOver(card: HTMLElement) {
  const gap = card.parentElement?.querySelector<HTMLElement>(":scope > [data-gap]");
  return gap && gap.offsetTop < card.offsetTop ? gap.offsetHeight + GAP : 0;
}

/** Cards that make room for another one glide to where they stand then. */
export function useGlide(box: RefObject<HTMLElement | null>) {
  const before = useRef<Map<string, { stage: string; top: number }>>(undefined);
  const read = () => {
    const all = new Map<string, { stage: string; top: number; card: HTMLElement }>();
    for (const list of box.current?.querySelectorAll<HTMLElement>("[data-stage] > ul") ?? []) {
      const { stage = "" } = list.parentElement!.dataset;
      for (const card of list.querySelectorAll<HTMLElement>("[data-id]:not([data-apart])"))
        all.set(card.dataset["id"]!, { stage, top: card.offsetTop - list.scrollTop, card });
    }
    return all;
  };
  useLayoutEffect(() => {
    const last = before.current;
    before.current = undefined;
    if (!last || isCalm()) return;
    for (const [id, { stage, top, card }] of read()) {
      const was = last.get(id);
      if (!was || was.stage !== stage || Math.abs(was.top - top) < 1) continue;
      // The card and not its place, which others measure.
      card.firstElementChild?.animate(
        [{ transform: `translateY(${String(was.top - top)}px)` }, { transform: "none" }],
        { duration: 160, easing: EASE },
      );
    }
  });
  /** Remember where they stand before something changes. */
  return () => void (before.current ??= read());
}
