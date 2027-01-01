/** What a look can show as letters, if its name says so too. */
const TEXT = /\.(txt|md|csv|json)$/i;
export const isText = (type: string, name: string) => type === "text/plain" && TEXT.test(name);

/** So many letters are shown. More would be slow to draw, and nobody reads that here. */
const MOST = 20_000;
/** No sign has more parts than this. */
const AFTER = 200;
/** Signs that no text has, except for tabs and the ends of lines. */
// eslint-disable-next-line no-control-regex
const noText = /[\u0000-\u0008\u000b\u000e-\u001f\u007f]/;

export type Words = { text: string; isCut: boolean };

/** The beginning of a text. Nothing if this is not one, whatever it is called. */
export function wordsOf(bytes: Uint8Array): Words | undefined {
  let all: string;
  try {
    all = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
  if (noText.test(all)) return undefined;
  // Twice as much is enough for any letter and any end of a line, and a little more shows what follows.
  const near = all.slice(0, MOST * 2 + AFTER).replace(/\r\n?/g, "\n");
  let end = 0;
  let count = 0;
  for (const letter of near) {
    if (count === MOST) break;
    count++;
    end += letter.length;
  }
  if (end === near.length) return { text: near, isCut: false };
  // A sign can be made of many parts, and then it goes as a whole.
  const from = Math.max(0, end - AFTER);
  const last = [...new Intl.Segmenter().segment(near.slice(from, end + AFTER))].findLast(
    ({ index }) => from + index <= end,
  );
  return { text: near.slice(0, last ? from + last.index : end), isCut: true };
}
