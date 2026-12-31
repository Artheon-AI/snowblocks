import { useLayoutEffect, useRef } from "react";

/**
 * Does this once the component is gone, with what it was drawn with last. React also takes one away
 * and puts it back at once while the app is developed, which is not that.
 */
export function useWhenGone(then: () => void) {
  const latest = useRef(then);
  useLayoutEffect(() => void (latest.current = then));
  const isHere = useRef(false);
  useLayoutEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      queueMicrotask(() => !isHere.current && latest.current());
    };
  }, []);
}
