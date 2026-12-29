import { useLayoutEffect, useRef, type RefObject } from "react";

import type { RowsHeld } from "./use-rows-held";

/**
 * When the list gets another order, the row in which somebody works stays where it is, or else the
 * first one in sight. `box` scrolls, and all rows in it have the same height.
 */
export function useRowsInPlace(
  box: RefObject<HTMLElement | null>,
  { list, ids }: Pick<RowsHeld, "list" | "ids">,
  height: number,
  /** The row in which somebody works. */
  selected: { id: string } | undefined,
) {
  const before = useRef({ list, ids });
  useLayoutEffect(() => {
    const [{ list: from, ids: old }, at] = [before.current, box.current!];
    before.current = { list, ids };
    // Another list begins at its first row.
    if (from !== list) return void (at.scrollTop = 0);
    if (old === ids) return;
    const first = Math.floor(at.scrollTop / height);
    const own = old.indexOf(selected?.id ?? "");
    const isInSight = own >= first && own * height < at.scrollTop + at.clientHeight;
    const was = isInSight ? own : first;
    const now = ids.indexOf(old[was] ?? "");
    // At the top they want to see what comes first.
    if (now >= 0 && (isInSight || first)) at.scrollTop += (now - was) * height;
  }, [box, list, ids, height, selected?.id]);
}
