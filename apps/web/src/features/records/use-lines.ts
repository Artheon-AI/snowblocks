import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type RefObject,
} from "react";

import { createHeights } from "./heights";

/** So many lines are drawn at once, so that scrolling by one draws nothing new. */
const STEP = 10;
const LINE = 40;

/** How high lines are that were drawn. Every group of a page can use the same. */
export function createLineHeights(guess = LINE) {
  const { watch, ...heights } = createHeights(guess);
  // Lines that are drawn for another height have to wait for the next frame.
  return {
    ...heights,
    watch: (tell: () => void) => {
      let frame = 0;
      const stop = watch(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(tell);
      });
      return () => {
        cancelAnimationFrame(frame);
        stop();
      };
    },
  };
}
export type LineHeights = ReturnType<typeof createLineHeights>;

const boxOf = (list: HTMLElement | null) =>
  list?.closest<HTMLElement>("[data-keeps], [data-scrolls], .page-scroll");

/** The last of these places that is not below `height`. */
function lineAt(tops: number[], height: number) {
  let [low, high] = [0, Math.max(0, tops.length - 2)];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle]! <= height) low = middle;
    else high = middle - 1;
  }
  return low;
}

/**
 * The empty space for lines that are not drawn. After a long way at once only that is in sight. The
 * browser must not hold on to it, or the list moves along with it once the lines are there.
 */
export const spaceOf = (height: number) => ({ height, overflowAnchor: "none" as const });

/**
 * Which lines of `list` are drawn: those in sight in the box that scrolls, and as many again on
 * both sides. So a long list costs no more than a short one. The others are empty space between
 * them, as high as they are or would be.
 */
export function useLines(
  list: RefObject<HTMLElement | null>,
  heights: LineHeights,
  {
    ids,
    count,
    kept,
  }: {
    ids: string[];
    /** Some of them can have no ID yet. */
    count: number;
    /** This one is drawn wherever they scroll, because it has the keyboard. */
    kept: string | undefined;
  },
) {
  const { of, usual } = useSyncExternalStore(heights.watch, heights.get);
  const tops = useMemo(() => {
    const all = [0];
    for (const id of ids) all.push(all.at(-1)! + of(id));
    return all;
  }, [ids, of]);
  const [seen, setSeen] = useState({ from: 0, to: 4 * STEP });
  const look = useCallback(() => {
    const box = boxOf(list.current);
    if (!box) return;
    const { clientHeight: high } = box;
    const gone = box.getBoundingClientRect().top - list.current!.getBoundingClientRect().top;
    const from = Math.floor(lineAt(tops, gone - high) / STEP) * STEP;
    const to = Math.ceil((lineAt(tops, gone + 2 * high) + 1) / STEP) * STEP;
    setSeen((now) => (now.from === from && now.to === to ? now : { from, to }));
  }, [list, tops]);
  useLayoutEffect(() => {
    // The page can come together with its lines, and has no ref to it before they are there.
    const at = boxOf(list.current)!;
    let frame = 0;
    // What it draws then can change a height again, which has to wait for the next frame.
    const watch = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(look);
    });
    watch.observe(at);
    // What stands above it can grow or go.
    watch.observe(at.firstElementChild!);
    at.addEventListener("scroll", look, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      watch.disconnect();
      at.removeEventListener("scroll", look);
    };
  }, [list, look]);
  const from = Math.min(seen.from, ids.length);
  const to = Math.min(seen.to, ids.length);
  const keptAt = kept === undefined ? -1 : ids.indexOf(kept);
  const parts: ({ id: string } | { space: number; after: string })[] = [];
  let last = 0;
  const draw = (first: number, end: number) => {
    if (first >= end) return;
    if (first > last) parts.push({ space: tops[first]! - tops[last]!, after: ids[last]! });
    for (const id of ids.slice(first, end)) parts.push({ id });
    last = end;
  };
  if (keptAt >= 0 && keptAt < from) draw(keptAt, keptAt + 1);
  draw(from, to);
  if (keptAt >= to) draw(keptAt, keptAt + 1);
  const rest = tops.at(-1)! - tops[last]! + Math.max(0, count - ids.length) * usual;
  if (rest > 0) parts.push({ space: rest, after: "end" });
  return { parts, from, to };
}
