/** One form for each meaning, so that two texts that mean the same are written the same. */
import {
  addressOf,
  breaks,
  gaps,
  isMention,
  noLetters,
  wellFormed,
  type Block,
  type Line,
  type Piece,
  type Words,
} from "./format";

const begins = /(?<![A-Za-z0-9_])https?:\/\//gi;
const ends = new RegExp(String.raw`${gaps.source}|[<>"[\]\\\x60|]`);
/** The addresses that stand in these letters. */
export function addressesIn(text: string): { from: number; to: number }[] {
  const found: { from: number; to: number }[] = [];
  begins.lastIndex = 0;
  for (let match = begins.exec(text); match; match = begins.exec(text)) {
    const from = match.index;
    const length = text.slice(from).search(ends);
    let to = length === -1 ? text.length : from + length;
    // How many more brackets it closes than it opens.
    let extra = 0;
    for (const letter of text.slice(from, to))
      extra += letter === ")" ? 1 : letter === "(" ? -1 : 0;
    for (; to > from; to--) {
      const last = text[to - 1]!;
      if (last === ")" && extra > 0) extra--;
      else if (!".,;:!?".includes(last)) break;
    }
    const hasMore = to > from + match[0].length;
    if (hasMore && addressOf(text.slice(from, to))) found.push({ from, to });
    begins.lastIndex = Math.max(to, from + match[0].length);
  }
  return found;
}

const same = (one: Piece, other: Piece) =>
  !isMention(one) &&
  !isMention(other) &&
  !one.bold === !other.bold &&
  !one.italic === !other.italic &&
  one.link === other.link;
/** Letters that look the same are one piece, and only what is so is said. */
function join(line: Line): Line {
  const joined: Line = [];
  for (const piece of line) {
    const looks = { ...(piece.bold && { bold: true }), ...(piece.italic && { italic: true }) };
    const last = joined.at(-1);
    if (isMention(piece)) joined.push({ mention: piece.mention, id: piece.id, ...looks });
    else if (last && !isMention(last) && same(last, piece)) last.text += piece.text;
    else if (piece.text)
      joined.push({ text: piece.text, ...(piece.link && { link: piece.link }), ...looks });
  }
  return joined;
}

/** Bold, italic and links neither begin nor end with a space. */
function trimMark(line: Line, mark: "bold" | "italic" | "link"): Line {
  const markOf = (piece: Piece | undefined) => piece && (piece as Words)[mark];
  const plain = (piece: Words, text: string): Words => {
    const { [mark]: _, ...rest } = piece;
    return { ...rest, text };
  };
  /** Take the spaces off one end of each run. */
  const oneEnd = (pieces: Line, isStart: boolean) => {
    const out: Line = [];
    let isInside = false;
    let last: Piece | undefined;
    for (const piece of pieces) {
      const value = markOf(piece);
      if (!value || value !== markOf(last)) isInside = false;
      last = piece;
      if (!value || isInside || isMention(piece)) {
        isInside = !!value;
        out.push(piece);
        continue;
      }
      const spaces = isStart ? /^[ \t]*/.exec(piece.text)![0] : /[ \t]*$/.exec(piece.text)![0];
      const words = isStart
        ? piece.text.slice(spaces.length)
        : piece.text.slice(0, piece.text.length - spaces.length);
      const parts = [plain(piece, spaces), { ...piece, text: words }].filter(({ text }) => text);
      out.push(...parts);
      isInside = !!words;
    }
    return out;
  };
  return oneEnd(oneEnd(line, true).reverse(), false).reverse();
}

function trimLine(line: Line): Line {
  const pieces = join(line);
  for (const [end, spaces] of [
    [0, /^[ \t]+/],
    [-1, /[ \t]+$/],
  ] as const) {
    for (let piece = pieces.at(end); piece && !isMention(piece); piece = pieces.at(end)) {
      piece.text = piece.text.replace(spaces, "");
      if (piece.text) break;
      if (end) pieces.pop();
      else pieces.shift();
    }
  }
  return pieces;
}

function tidyLine(line: Line): Line {
  let pieces = trimLine(line);
  for (const mark of ["bold", "italic", "link"] as const) pieces = trimMark(pieces, mark);
  // Each address is a link, whether somebody made it one or not.
  const linked = join(pieces).flatMap((piece): Piece[] => {
    if (isMention(piece) || piece.link) return [piece];
    const { text, ...looks } = piece;
    const parts: Piece[] = [];
    let at = 0;
    for (const { from, to } of addressesIn(text)) {
      const link = text.slice(from, to);
      parts.push({ text: text.slice(at, from), ...looks }, { text: link, link, ...looks });
      at = to;
    }
    return [...parts, { text: text.slice(at), ...looks }];
  });
  return join(linked);
}

/** Lines may have come in with a break in their letters, from an editor or a page. */
function linesOf(lines: Line[]): Line[] {
  return lines.flatMap((line) => {
    const split: Line[] = [[]];
    for (const piece of line) {
      if (isMention(piece)) split.at(-1)!.push(piece);
      else {
        const { link, ...words } = piece;
        const address = link && addressOf(link);
        const parts = wellFormed(piece.text).split(breaks);
        for (const [at, part] of parts.entries()) {
          if (at) split.push([]);
          const text = part.replace(noLetters, "");
          split.at(-1)!.push({ ...words, text, ...(address && { link: address }) });
        }
      }
    }
    return split.map(tidyLine);
  });
}

export function tidy(blocks: Block[]): Block[] {
  return blocks.flatMap(({ kind, done, lines }): Block[] => {
    const tidied = linesOf(lines);
    if (kind === "paragraph") {
      // An empty line ends a paragraph.
      const parts: Block[] = [];
      let isOpen = false;
      for (const line of tidied) {
        if (line.length && isOpen) parts.at(-1)!.lines.push(line);
        else if (line.length) parts.push({ kind, lines: [line] });
        isOpen = !!line.length;
      }
      return parts;
    }
    const full = tidied.filter((line) => line.length);
    if (kind === "tick") return [{ kind, done: !!done, lines: full }];
    if (kind === "bullet" || kind === "number") return [{ kind, lines: full }];
    // A heading has one line.
    const [first, ...rest] = full;
    const under: Block[] = rest.length ? [{ kind: "paragraph", lines: rest }] : [];
    return [{ kind, lines: first ? [first] : [] }, ...under];
  });
}
