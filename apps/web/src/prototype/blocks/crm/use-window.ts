// PROTOTYPE ONLY. Only the lines in sight are drawn, and some above and below them. That is what
// keeps a table of five thousand rows as quick as one of fifty.
import { useLayoutEffect, useState, type RefObject } from "react";

const STEP = 12;
const LONG = 90;

export type Window = { from: number; to: number; before: number; after: number; size: number };

/** `size` is the height every line has. It is measured from `probe`, an element as high as one. */
export function useWindow(
  box: RefObject<HTMLElement | null>,
  probe: RefObject<HTMLElement | null>,
  count: number,
): Window {
  const [size, setSize] = useState(40);
  const [seen, setSeen] = useState({ from: 0, to: LONG });
  const long = count > LONG;
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const measure = () => el.offsetHeight > 0 && setSize(el.offsetHeight);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [probe]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !long) return;
    const look = () => {
      const first = Math.floor(el.scrollTop / size / STEP) * STEP;
      const from = Math.max(0, first - STEP);
      const to = first + Math.ceil(el.clientHeight / size / STEP) * STEP + STEP * 2;
      setSeen((now) => (now.from === from && now.to === to ? now : { from, to }));
    };
    look();
    el.addEventListener("scroll", look, { passive: true });
    const watch = new ResizeObserver(look);
    watch.observe(el);
    return () => {
      el.removeEventListener("scroll", look);
      watch.disconnect();
    };
  }, [box, long, size, count]);
  if (!long) return { from: 0, to: count, before: 0, after: 0, size };
  const to = Math.min(count, seen.to);
  const from = Math.min(seen.from, to);
  return { from, to, before: from * size, after: (count - to) * size, size };
}
