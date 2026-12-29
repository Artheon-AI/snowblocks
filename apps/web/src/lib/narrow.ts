import { useLayoutEffect, useState, useSyncExternalStore, type RefObject } from "react";

/** Whether the window is narrower than a width of the styles. */
function narrowerThan(width: string) {
  const wide = matchMedia(`(min-width: ${width})`);
  const subscribe = (changed: () => void) => {
    wide.addEventListener("change", changed);
    return () => wide.removeEventListener("change", changed);
  };
  return () => useSyncExternalStore(subscribe, () => !wide.matches);
}
/** Whether this is a phone, or a window as narrow as one. The same width as `sm:`. */
export const useNarrow = narrowerThan("40rem");
/** Whether two parts of a page have no room beside each other. The same width as `md:`. */
export const useOnePart = narrowerThan("48rem");
/** How wide a part of the page is itself, such as a record beside a table. */
export function useWidth(part: RefObject<HTMLElement | null>, start: number) {
  const [width, setWidth] = useState(start);
  useLayoutEffect(() => {
    const element = part.current;
    if (!element) return;
    const measure = () => setWidth(element.clientWidth);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(element);
    return () => watch.disconnect();
  }, [part]);
  return width;
}
