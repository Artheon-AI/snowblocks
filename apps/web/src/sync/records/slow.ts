import type { createSaid } from "./said";
import type { Writing } from "./written";

/** Whoever waits longer for a save is told that it is not done. */
const SLOW = 2_000;

/** Says of a text that it is not saved once that takes long, whatever it waits for. */
export function createSlow({
  said: { isDirty, isNeeding },
  isOver,
  changed,
}: {
  said: ReturnType<typeof createSaid>;
  isOver: () => boolean;
  changed: (one: Writing) => void;
}) {
  /** It has words that are not saved, which nobody is typing at and nobody was asked about. */
  const isWaiting = (one: Writing) => isDirty(one) && (!!one.sent || !one.rest) && !isNeeding(one);
  /** It got on, so the time begins anew. */
  function moves(one: Writing) {
    clearTimeout(one.slow);
    [one.slow, one.isSlow] = [undefined, false];
  }
  function time(one: Writing) {
    if (isOver() || (one.isSlow && isDirty(one))) return;
    if (!isWaiting(one)) return moves(one);
    one.slow ??= setTimeout(() => {
      one.isSlow = true;
      changed(one);
    }, SLOW);
  }
  return { time, moves };
}
