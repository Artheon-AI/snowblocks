import { useCallback, useLayoutEffect, useState, type RefObject } from "react";

/** So many more rows are drawn above and below those in sight. */
const SPARE = 12;

/**
 * Which rows are in sight in `box`, which scrolls. All of them are as high as `probe`, which stands
 * where the first one begins. So nothing else has to be measured, and a long list costs no more
 * than a short one.
 */
export function useRows(
  box: RefObject<HTMLElement | null>,
  probe: RefObject<HTMLElement | null>,
  count: number,
) {
  const [height, setHeight] = useState(40);
  const [seen, setSeen] = useState({ from: 0, to: 60 });
  const measure = useCallback(() => {
    if (!box.current || !probe.current) return;
    const { clientHeight } = box.current;
    const gone = Math.max(
      0,
      box.current.getBoundingClientRect().top - probe.current.getBoundingClientRect().top,
    );
    const row = probe.current.offsetHeight || 40;
    setHeight(row);
    // In steps, so that scrolling by a row draws nothing new.
    const from = Math.max(0, Math.floor(gone / row / SPARE - 1) * SPARE);
    const to = Math.ceil((gone + clientHeight) / row / SPARE + 1) * SPARE;
    setSeen((now) => (now.from === from && now.to === to ? now : { from, to }));
  }, [box, probe]);
  useLayoutEffect(() => {
    // It measures once at the start as well.
    const watch = new ResizeObserver(measure);
    const at = box.current!;
    watch.observe(at);
    watch.observe(probe.current!);
    at.addEventListener("scroll", measure, { passive: true });
    return () => {
      watch.disconnect();
      at.removeEventListener("scroll", measure);
    };
  }, [box, probe, measure]);
  return { height, from: Math.min(seen.from, count), to: Math.min(seen.to, count) };
}
