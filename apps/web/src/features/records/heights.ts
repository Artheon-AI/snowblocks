/** So many cards say how high one is that nobody saw yet. */
const ENOUGH = 5;
/**
 * How high the cards of a column are, or the lines of a list, as far as they were drawn. Each is as
 * high as what it says, so nobody knows it before. Until then it is a `guess`.
 */
export function createHeights(guess: number) {
  let known = new Map<string, number>();
  /** Those whose record was there, so they say how high cards are here. */
  const read = new Map<string, number>();
  let usual = guess;
  /** Each answer is a new one, so whoever has it knows that a height is another. */
  const answer = () => {
    const [heights, other] = [known, usual];
    return { of: (id: string) => heights.get(id) ?? other, usual: other };
  };
  let now = answer();
  const watching = new Set<() => void>();
  const watch = new ResizeObserver((entries) => {
    let isOther = false;
    for (const { target, borderBoxSize } of entries) {
      const { id = "", read: isRead } = (target as HTMLElement).dataset;
      const height = borderBoxSize[0]!.blockSize;
      // A card that just went away has no height any more.
      if (!height || known.get(id) === height) continue;
      if (!isOther) known = new Map(known);
      known.set(id, height);
      isOther = true;
      // It stays from then on, or what is far away would move while somebody scrolls.
      if (isRead === undefined || read.size >= ENOUGH) continue;
      read.set(id, height);
      usual = Math.round([...read.values()].reduce((all, one) => all + one) / read.size);
    }
    if (!isOther) return;
    now = answer();
    watching.forEach((tell) => tell());
  });
  return {
    get: () => now,
    watch: (tell: () => void) => {
      watching.add(tell);
      return () => void watching.delete(tell);
    },
    observe: (card: HTMLElement) => {
      watch.observe(card);
      return () => watch.unobserve(card);
    },
  };
}
export type Heights = ReturnType<typeof createHeights>;
