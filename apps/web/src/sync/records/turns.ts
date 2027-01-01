/** Between two of those that waited. */
const PAUSE = 250;

/** Do something with each of these, one after the other. */
export function createTurns<One extends { viewers: number }>(go: (one: One) => void) {
  const line = new Set<One>();
  let pause: ReturnType<typeof setTimeout> | undefined;
  function next() {
    pause = undefined;
    const [one] = line;
    if (!one) return;
    line.delete(one);
    pause = setTimeout(next, PAUSE);
    go(one);
  }
  return {
    take(one: One) {
      // Whoever looks at it waits for nobody.
      if (one.viewers) return go(one);
      line.add(one);
      if (!pause) next();
    },
    /** Somebody looks at it now. */
    hurry(one: One) {
      if (line.delete(one)) go(one);
    },
    end: () => clearTimeout(pause),
  };
}
