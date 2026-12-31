/** When somebody last moved or pressed a pointer or scrolled, and when they did that or used a key. */
let pointed = -Infinity;
let touched = -Infinity;
let isWatching = false;
let place = "";

function watch() {
  if (isWatching || typeof window === "undefined") return;
  isWatching = true;
  const point = (event: Event) => {
    if (event.type === "pointermove") {
      const { screenX, screenY } = event as PointerEvent;
      const now = `${String(screenX)} ${String(screenY)}`;
      // A browser also says it when something moved under a pointer that rests.
      if (now === place) return;
      place = now;
    }
    pointed = touched = performance.now();
  };
  const how = { capture: true, passive: true };
  for (const name of ["pointermove", "pointerdown", "wheel", "touchmove"])
    window.addEventListener(name, point, how);
  for (const name of ["keydown", "input"])
    window.addEventListener(name, () => (touched = performance.now()), how);
}

/** So long a pointer that rests can still be about to press. */
export const RESTS = 3000;
/** Whoever touched nothing for so long is not at work here. */
const LEFT = 60_000;

/** What the hands of whoever looks do, for what must not move under them or can wait for them. */
export type Hands = {
  /** The pointer is not about to press. */
  rest: () => boolean;
  /** Nobody uses the pointer or the keys. */
  areOff: () => boolean;
  /** Nobody sees the page, or it has no connection. */
  isAway: () => boolean;
};
export function handsHere(): Hands {
  watch();
  return {
    rest: () => performance.now() - pointed >= RESTS,
    areOff: () => performance.now() - touched >= LEFT,
    isAway: () => document.hidden || !navigator.onLine,
  };
}
