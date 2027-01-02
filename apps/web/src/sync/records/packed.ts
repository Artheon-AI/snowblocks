/** A text from here on is kept once, however often it is said. */
const LONG = 64;
type Packed = { is: unknown; texts: string[] };

/**
 * As JSON, with each long text in it once. What somebody writes is there up to six times, as it was,
 * as it is and as it was sent, and a browser has room for five million letters in all.
 */
export function pack(value: unknown) {
  const texts = new Map<string, number>();
  const is = JSON.stringify(value, (_, one: unknown) => {
    if (typeof one !== "string" || one.length < LONG) return one;
    if (!texts.has(one)) texts.set(one, texts.size);
    return { $: texts.get(one) };
  });
  return `{"is":${is},"texts":${JSON.stringify([...texts.keys()])}}`;
}
/** What was packed, or what an earlier version kept as it is. */
export function unpack(text: string): unknown {
  const all = JSON.parse(text) as Partial<Packed>;
  if (!all.texts) return all;
  const { texts } = all;
  const put = (one: unknown): unknown => {
    if (Array.isArray(one)) return one.map(put);
    if (typeof one !== "object" || !one) return one;
    if ("$" in one) return texts[one.$ as number];
    return Object.fromEntries(Object.entries(one).map(([key, part]) => [key, put(part)]));
  };
  return put(all.is);
}
