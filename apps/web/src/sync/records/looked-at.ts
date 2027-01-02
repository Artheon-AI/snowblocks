/** So long a list or a timeline stays after the last one who looked at it. */
const KEPT = 60_000;
export type LookedAt = { isShown: () => boolean; show: () => () => void };
const leaving = new WeakMap<object, ReturnType<typeof setTimeout>>();

/** Say that nobody looks at it any more. It goes after a while, for whoever comes back to it. */
function letGo<T extends LookedAt>(all: Map<string, T>, key: string, one: T) {
  clearTimeout(leaving.get(one));
  const go = () => !one.isShown() && all.get(key) === one && all.delete(key);
  leaving.set(one, setTimeout(go, KEPT));
}
/** The one with this key, which is let go a while after nobody looks at it any more. */
export function keep<T extends LookedAt>(all: Map<string, T>, key: string, make: () => T): T {
  const known = all.get(key);
  if (known) return known;
  const made = make();
  const one: T = {
    ...made,
    show() {
      // It can have been let go while its page was only hidden.
      if (!all.has(key)) all.set(key, one);
      const hide = made.show();
      return () => {
        hide();
        letGo(all, key, one);
      };
    },
  };
  all.set(key, one);
  // Also one that nobody ever looks at.
  letGo(all, key, one);
  return one;
}
