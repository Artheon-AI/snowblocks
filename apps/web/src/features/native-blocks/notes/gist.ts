import { isMention } from "./format";
import { nameIn, type NameOf } from "./names";
import { read } from "./read";

/** A closed line has no room for more. */
const ENOUGH = 600;
/** The first words of a text on one line, as the server gives them for a list. */
export const gistOf = (text: string, nameOf: NameOf) =>
  read(text.slice(0, ENOUGH))
    .flatMap(({ lines }) => lines)
    .map((line) =>
      line.map((piece) => (isMention(piece) ? nameIn(nameOf, piece) : piece.text)).join(""),
    )
    // A heading or an item has no full stop of its own, and here it stands beside the next line.
    .map((line, at, all) =>
      at < all.length - 1 && /[\p{L}\p{N}]$/u.test(line) ? `${line}.` : line,
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
