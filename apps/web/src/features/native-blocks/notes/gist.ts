import { fold } from "@/lib/fold";
import { isMention } from "./format";
import { nameIn, type NameOf } from "./names";
import { read } from "./read";

/** A closed line has no room for more. */
const ENOUGH = 600;
const linesOf = (text: string, nameOf: NameOf) =>
  read(text)
    .flatMap(({ lines }) => lines)
    .map((line) =>
      line.map((piece) => (isMention(piece) ? nameIn(nameOf, piece) : piece.text)).join(""),
    );
const joined = (lines: string[]) =>
  lines
    // A heading or an item has no full stop of its own, and here it stands beside the next line.
    .map((line, at, all) =>
      at < all.length - 1 && /[\p{L}\p{N}]$/u.test(line) ? `${line}.` : line,
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
/** The first words of a text on one line, as the server gives them for a list. */
export const gistOf = (text: string, nameOf: NameOf) =>
  joined(linesOf(text.slice(0, ENOUGH), nameOf));
/** The same where the server gave it. It stops in the middle of a word if there is more. */
export function gistIn(excerpt: string) {
  const letters = Array.from(excerpt);
  if (letters.length < LONG) return excerpt;
  const space = letters.lastIndexOf(" ");
  return `${letters.slice(0, space > LONG - BEFORE ? space : LONG).join("")}…`;
}

/** So many letters into a text people still see what they look for. */
const SEEN = 40;
/** So many letters before it say what it is about. */
const BEFORE = 20;
/** As long as the first words are. */
const LONG = 160;
/**
 * What the row of a note says of its text: the first words without a greeting and without the name
 * at the end, or those around what somebody looks for. The server gives it for a list, and this is
 * the same for what somebody types now.
 */
export function rowOf(text: string, nameOf: NameOf, search: string) {
  const wanted = fold(search).trim().split(/\s+/).filter(Boolean);
  // Without a search nobody sees more than the beginning, however long the text is.
  let lines = linesOf(wanted.length ? text : text.slice(0, ENOUGH), nameOf);
  if (/^(Hi|Hello|Dear|Good morning)(?![\p{L}\p{N}]).*,$/u.test(lines[0] ?? ""))
    lines = lines.slice(1);
  if (lines.length > 1 && !/\s/.test(lines.at(-1)!)) lines = lines.slice(0, -1);
  const all = joined(lines);
  const letters = Array.from(all.slice(0, 1).toUpperCase() + all.slice(1));
  return passageIn(letters, wanted) ?? letters.slice(0, LONG).join("");
}
function passageIn(letters: string[], wanted: string[]) {
  if (!wanted.length) return undefined;
  let folded = "";
  /** For each letter of it the one that it is from. */
  const from: number[] = [];
  letters.forEach((letter, at) => {
    folded += fold(letter);
    while (from.length < folded.length) from.push(at);
  });
  const whole = folded.indexOf(wanted.join(" "));
  const each = wanted.map((word) => folded.indexOf(word)).filter((found) => found >= 0);
  const found = whole >= 0 ? whole : Math.min(...each);
  const at = from[found];
  if (at === undefined || at <= SEEN) return undefined;
  const near = at - BEFORE;
  const space = letters.lastIndexOf(" ", near - 1) + 1;
  // A long address has no space, and nobody needs all of it before the word.
  const start = near - space > BEFORE ? near : space;
  return `…${letters.slice(start, start + LONG).join("")}`;
}
