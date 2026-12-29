import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";
import { flushSync } from "react-dom";

import type { Top } from "@/features/records/way-back";
import { cardAt, createHeights, GAP, placesOf } from "./heights";

/** So many more cards are read before somebody gets there. */
const AHEAD = 30;

/**
 * Which cards of a column are drawn. Cards are not all equally high, so the first one in sight
 * stays where it is, whatever changes above it: a card that turns out higher, one that somebody
 * else adds, or one that goes. At the very top the first card stays the first.
 */
export function useCards(
  box: RefObject<HTMLElement | null>,
  {
    ids,
    count,
    start,
    note,
  }: {
    ids: string[];
    /** Some of them can have no ID yet. */
    count: number;
    start: Top | undefined;
    /** What is the first one in sight now. */
    note: (top: Top | undefined) => void;
  },
) {
  const [heights] = useState(createHeights);
  const { of, usual } = useSyncExternalStore(heights.watch, heights.get);
  const tops = useMemo(() => placesOf(ids, of), [ids, of]);
  const [top, setTop] = useState(start);
  /** The same without waiting until it is drawn. */
  const now = useRef(start);
  /** Where the column was when somebody last looked. */
  const looked = useRef<number>(undefined);
  const [high, setHigh] = useState(() => window.innerHeight);
  /** The one with the keyboard stays, wherever they scroll. */
  const [held, hold] = useState<string>();

  const rowOf = ({ id, row }: Top) => {
    const found = ids.indexOf(id);
    return found < 0 ? Math.min(row, Math.max(0, ids.length - 1)) : found;
  };
  const from = top ? tops[rowOf(top)]! + (top.offset ?? 0) : 0;
  const first = cardAt(tops, from - high);
  const end = ids.length ? cardAt(tops, from + 2 * high) + 1 : 0;
  const drawn = ids.slice(first, end).map((id, at) => ({ id, row: first + at }));
  const heldAt = held === undefined ? -1 : ids.indexOf(held);
  const isApart = heldAt >= 0 && (heldAt < first || heldAt >= end);
  if (isApart) drawn[heldAt < first ? "unshift" : "push"]({ id: held!, row: heldAt });

  /** Look which card is the first one in sight. */
  const look = useCallback(() => {
    const at = box.current;
    if (!at) return;
    const { top: edge } = at.getBoundingClientRect();
    let next: Top | undefined;
    if (at.scrollTop > 0) {
      const cards = [...at.querySelectorAll<HTMLElement>("[data-id]")];
      const card = cards.find((one) => one.getBoundingClientRect().bottom > edge);
      const row = card ? Number(card.dataset["row"]) : cardAt(tops, at.scrollTop);
      // Whoever pulls the scrollbar can be far from every card that is drawn.
      const isNear = card && card.getBoundingClientRect().top < edge + at.clientHeight;
      const place = isNear ? row : cardAt(tops, at.scrollTop);
      const begins = isNear ? card.getBoundingClientRect().top - edge + at.scrollTop : tops[place]!;
      const id = ids[place];
      if (id !== undefined) next = { id, row: place, offset: at.scrollTop - begins };
    }
    now.current = next;
    looked.current = at.scrollTop;
    setTop(next);
    note(next);
  }, [box, ids, tops, note]);
  useLayoutEffect(() => {
    const at = box.current!;
    at.addEventListener("scroll", look, { passive: true });
    return () => at.removeEventListener("scroll", look);
  }, [box, look]);
  useLayoutEffect(() => {
    const at = box.current!;
    const watch = new ResizeObserver(() => setHigh(at.clientHeight));
    watch.observe(at);
    return () => watch.disconnect();
  }, [box]);
  // Whatever was drawn, the first one in sight stands where it stood.
  useLayoutEffect(() => {
    const at = box.current!;
    if (!now.current || !ids.length) return;
    const id = ids[rowOf(now.current)]!;
    const card = at.querySelector(`[data-id="${CSS.escape(id)}"]`);
    if (!card) return;
    const begins = card.getBoundingClientRect().top - at.getBoundingClientRect().top + at.scrollTop;
    // They can have scrolled since then, which the browser says a moment later. A column that got
    // shorter ends sooner, and that is nobody's scrolling.
    const by = at.scrollTop - (looked.current ?? at.scrollTop);
    const isCut = by < 0 && at.scrollTop >= at.scrollHeight - at.clientHeight - 1;
    const wanted = begins + (now.current.offset ?? 0) + (isCut ? 0 : by);
    if (Math.abs(at.scrollTop - wanted) >= 1) at.scrollTo({ top: wanted });
    looked.current = at.scrollTop - (isCut ? 0 : by);
  });

  const behind = Math.max(0, count - ids.length) * (usual + GAP);
  return {
    drawn: drawn.map((one) => ({
      ...one,
      // Out of the row of the others it needs its place said.
      ...(isApart && one.row === heldAt && { top: tops[heldAt]! }),
    })),
    /** The space of those that are not drawn. */
    above: first > 0 ? tops[first]! - tops[0]! - GAP : 0,
    below: tops.at(-1)! - tops[end]! + behind - GAP,
    observe: heights.observe,
    usual,
    /** Those that are drawn, and some more on both sides. */
    near: ids.slice(Math.max(0, first - AHEAD), end + AHEAD),
    /** The last one that somebody can see. */
    last: end + (end >= ids.length ? Math.ceil(high / usual) : 0),
    hold,
    /** Bring this one into sight, and draw it for that. */
    reveal(id: string) {
      flushSync(() => hold(id));
      const card = box.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"]`);
      card?.scrollIntoView({ block: "nearest", inline: "nearest" });
      look();
      return card ?? undefined;
    },
  };
}
