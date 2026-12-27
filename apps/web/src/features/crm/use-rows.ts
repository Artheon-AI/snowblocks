import { useCallback, useLayoutEffect, useState, type RefObject } from "react";

/** So many more rows are drawn above and below those in sight. */
const SPARE = 12;

/**
 * Which rows are in sight in `box`. All of them are as high as `probe`, so nothing else has to be
 * measured, and a long list costs no more than a short one.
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
    const { scrollTop, clientHeight } = box.current;
    const row = probe.current.offsetHeight || 40;
    setHeight(row);
    // In steps, so that scrolling by a row draws nothing new.
    const from = Math.max(0, Math.floor(scrollTop / row / SPARE - 1) * SPARE);
    const to = Math.ceil((scrollTop + clientHeight) / row / SPARE + 1) * SPARE;
    setSeen((now) => (now.from === from && now.to === to ? now : { from, to }));
  }, [box, probe]);
  useLayoutEffect(() => {
    // It measures once at the start as well.
    const watch = new ResizeObserver(measure);
    watch.observe(box.current!);
    watch.observe(probe.current!);
    return () => watch.disconnect();
  }, [box, probe, measure]);
  return { height, from: Math.min(seen.from, count), to: Math.min(seen.to, count), measure };
}
