import { useEffectEvent, useLayoutEffect, type RefObject } from "react";

import type { Spot } from "@/features/records/way-back";
import { goOnHere } from "@/lib/focus";

/** Which row somebody saw first. The list can have another order since. */
export function rowOf(spot: Spot | undefined, ids: string[]) {
  if (!spot?.top) return 0;
  const now = ids.indexOf(spot.top.id);
  return now < 0 ? spot.top.row : now;
}

/**
 * Whoever comes back to a list finds the same rows in sight, and it says where they were when it
 * goes away or the browser tab does. `box` scrolls, and each row in it is as high as `probe`.
 */
export function useSpot(
  box: RefObject<HTMLElement | null>,
  probe: RefObject<HTMLElement | null>,
  ids: string[],
  start: Spot | undefined,
  leave: (spot: Spot) => void,
  /** The keyboard goes on here. */
  goesOn = false,
) {
  const onStart = useEffectEvent((at: HTMLElement, height: number) => {
    at.scrollTo(start?.left ?? 0, rowOf(start, ids) * height + (start?.top?.offset ?? 0));
    if (goesOn) goOnHere(at);
  });
  const onLeave = useEffectEvent((at: HTMLElement, height: number) => {
    const row = Math.floor(at.scrollTop / height);
    const id = ids[row];
    leave({
      ...(id !== undefined && {
        top: { id, row, offset: at.scrollTop - row * height },
      }),
      left: at.scrollLeft,
    });
  });
  useLayoutEffect(() => {
    const [at, height] = [box.current!, probe.current!.offsetHeight];
    onStart(at, height);
    const end = () => onLeave(at, height);
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      end();
    };
  }, [box, probe]);
}
