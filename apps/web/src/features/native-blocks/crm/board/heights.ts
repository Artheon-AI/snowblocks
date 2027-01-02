/** The space between two cards. */
export const GAP = 8;
/** What stands over the first card, so that its edge can be seen. */
export const EDGE = 1;
/** As high as a card is before anybody saw it. */
export const CARD = 164;

/** Where each card begins, and at the end where one more would. */
export function placesOf(ids: string[], heightOf: (id: string) => number) {
  const tops = [EDGE];
  for (const id of ids) tops.push(tops.at(-1)! + heightOf(id) + GAP);
  return tops;
}
/** The card at this height, or the first or last one. */
export function cardAt(tops: number[], height: number) {
  let [low, high] = [0, Math.max(0, tops.length - 2)];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle]! <= height) low = middle;
    else high = middle - 1;
  }
  return low;
}
