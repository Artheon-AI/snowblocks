/** Finds in two lists what belongs together. */

/** Pairs of places, one in each list, both going up, with the most worth altogether. */
export function pair(
  many: number,
  others: number,
  worth: (one: number, other: number) => number,
): [number, number][] {
  const width = others + 1;
  const best = new Float64Array((many + 1) * width);
  for (let i = many - 1; i >= 0; i--)
    for (let j = others - 1; j >= 0; j--) {
      const value = worth(i, j);
      best[i * width + j] = Math.max(
        best[(i + 1) * width + j]!,
        best[i * width + j + 1]!,
        value && value + best[(i + 1) * width + j + 1]!,
      );
    }
  const pairs: [number, number][] = [];
  for (let i = 0, j = 0; i < many && j < others;) {
    const value = worth(i, j);
    if (value && best[i * width + j] === value + best[(i + 1) * width + j + 1]!)
      pairs.push([i++, j++]);
    else if (best[i * width + j] === best[(i + 1) * width + j]) i++;
    else j++;
  }
  return pairs;
}
/** More than this takes long, and then nothing in the middle is found again. */
export const most = 4_000_000;

/** How many of the words of two lines are in both, from 0 to 1. */
export function alike(one: string, other: string) {
  const [words, others] = [one.split(/[ \n]+/), other.split(/[ \n]+/)];
  const left = new Map<string, number>();
  for (const word of words) left.set(word, (left.get(word) ?? 0) + 1);
  let both = 0;
  for (const word of others) {
    const count = left.get(word) ?? 0;
    if (count) both++;
    left.set(word, count - 1);
  }
  // A word that somebody is in the middle of is not the same yet, but its beginning is.
  const start = Math.min(one.length, other.length, 3);
  const begins = start > 0 && one.slice(0, start) === other.slice(0, start) ? 0.05 : 0;
  return both / Math.max(words.length, others.length) + begins;
}
