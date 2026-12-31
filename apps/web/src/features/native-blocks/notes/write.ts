import {
  isItem,
  isMention,
  isSign,
  isSpace,
  markOf,
  type Block,
  type Line,
  type Piece,
} from "./format";
import { mentioned } from "./read";
import { addressesIn, tidy } from "./tidy";

/** The end of a line is like a space. */
const isGap = (letter: string | undefined) => letter === undefined || isSpace(letter);

/** The links of a line that need no brackets, because their letters are found as an address. */
function bareLinks(line: Line): Set<Piece> {
  const bare = new Set<Piece>();
  let group: Line = [];
  const decide = () => {
    let from = 0;
    const found = addressesIn(group.map((piece) => (isMention(piece) ? "" : piece.text)).join(""));
    for (const piece of group) {
      if (isMention(piece)) continue;
      const to = from + piece.text.length;
      if (piece.link && found.some((address) => address.from === from && address.to === to))
        bare.add(piece);
      from = to;
    }
    group = [];
  };
  for (const [at, piece] of line.entries()) {
    const last = line[at - 1];
    const nextLink = line[at + 1] as { link?: string } | undefined;
    const lastLink = last as { link?: string } | undefined;
    const isPlain =
      !isMention(piece) &&
      (!piece.link ||
        // The words of a link that is partly bold are more than this piece.
        (piece.link === piece.text &&
          piece.link !== nextLink?.link &&
          piece.link !== lastLink?.link));
    if (!isPlain || !last || !piece.bold !== !last.bold || !piece.italic !== !last.italic) decide();
    if (isPlain) group.push(piece);
  }
  decide();
  return bare;
}

/** The runs of pieces for which this is the same, by the place of each piece in the line. */
function runsOf<Value>(line: Line, valueOf: (piece: Piece) => Value | undefined) {
  const runs: { from: number; to: number }[] = [];
  for (const [at, piece] of line.entries()) {
    const value = valueOf(piece);
    const last = line[at - 1];
    if (value && last && value === valueOf(last)) runs[at - 1]!.to = at;
    runs[at] = value && last && value === valueOf(last) ? runs[at - 1]! : { from: at, to: at };
  }
  return runs;
}

/** From the end to the start, because a sign is told by what stands after it. */
function writeLine(line: Line): string {
  const bare = bareLinks(line);
  const linkOf = (piece: Piece | undefined) =>
    piece && !isMention(piece) && !bare.has(piece) ? piece.link : undefined;
  const links = runsOf(line, linkOf);
  const looks = (["bold", "italic"] as const).map((look) => ({
    look,
    stars: look === "bold" ? "**" : "*",
    runs: runsOf(line, (piece) => piece[look]),
  }));
  /**
   * The stars before the piece at this place. What begins and ends within the words of a link
   * stands in its brackets, all else outside of them.
   */
  const starsAt = (at: number) => {
    const stars = { ending: "", outside: "", beginning: "" };
    const [last, piece] = [line[at - 1], line[at]];
    const isNewLink = linkOf(last) !== linkOf(piece);
    for (const { look, stars: sign, runs } of looks) {
      if (!last?.[look] === !piece?.[look]) continue;
      if (isNewLink && last?.[look] && linkOf(last) && runs[at - 1]!.from > links[at - 1]!.from)
        stars.ending += sign;
      else if (isNewLink && piece?.[look] && linkOf(piece) && runs[at]!.to < links[at]!.to)
        stars.beginning += sign;
      else stars.outside += sign;
    }
    return stars;
  };
  /** The first letter of a piece, or the last one. */
  const letterOf = (piece: Piece | undefined, at: 0 | -1) =>
    piece && (isMention(piece) ? "@" : piece.text.at(at));

  // In parts, the last one first.
  const written: string[] = [];
  let next: string | undefined;
  const put = (part: string) => {
    if (!part) return;
    written.push(part);
    next = part[0];
  };
  /** Whether an @ here would be read as a mention. */
  const isMentioning = () => {
    mentioned.lastIndex = 0;
    return next === "[" && mentioned.test(`@${written.slice(-60).reverse().join("")}`);
  };
  for (let at = line.length - 1; at >= -1; at--) {
    const [piece, after] = [line[at], line[at + 1]];
    const [link, linkAfter] = [linkOf(piece), linkOf(after)];
    const stars = starsAt(at + 1);
    put(stars.beginning);
    if (linkAfter !== undefined && linkAfter !== link) put("[");
    put(stars.outside);
    if (link !== undefined && linkAfter !== link)
      put(`](${link.replace(/[()\\]/g, String.raw`\$&`)})`);
    put(stars.ending);
    if (!piece) break;
    if (isMention(piece)) {
      put(`@[${piece.mention}:${piece.id}]`);
      continue;
    }
    const { text } = piece;
    const isPlain = !piece.link && !piece.bold && !piece.italic;
    const before = letterOf(line[at - 1], -1);
    for (let i = text.length - 1; i >= 0; i--) {
      const letter = text[i]!;
      const isMeant =
        (letter === "\\" && isSign(next)) ||
        // Alone between two spaces it means nothing.
        (letter === "*" &&
          !(isPlain && isGap(text[i - 1] ?? before) && isGap(text[i + 1] ?? letterOf(after, 0)))) ||
        (letter === "[" && link !== undefined) ||
        (letter === "]" && (link !== undefined || next === "(")) ||
        (letter === "@" && isMentioning());
      put(isMeant ? `\\${letter}` : letter);
    }
  }
  return written.reverse().join("");
}

/** With a backslash before what would begin another kind of line. */
function asLetters(line: string) {
  const mark = markOf(line);
  if (!mark) return line;
  // A number is no sign, but what stands after it is.
  const at = mark.kind === "number" ? line.search(/[.)]/) : 0;
  return `${line.slice(0, at)}\\${line.slice(at)}`;
}

/** One block that is tidy. `step` is its place among the numbers that stand together. */
export function writeBlock({ kind, lines, done }: Block, step: number): string {
  const written = lines.map(writeLine);
  if (kind === "paragraph") return written.map(asLetters).join("\n");
  const [first = "", ...rest] = written;
  const mark = {
    heading: "##",
    subheading: "###",
    bullet: "-",
    // More than two digits would be no number of a list.
    number: `${String(Math.min(step, 99))}.`,
    tick: done ? "- [x]" : "- [ ]",
  }[kind];
  const isTick = kind === "bullet" && markOf(first)?.kind === "tick" && first.startsWith("[");
  const words = isTick ? `\\${first}` : first;
  return [words ? `${mark} ${words}` : mark, ...rest.map((line) => `  ${line}`)].join("\n");
}

/** Put blocks together that are written already. */
export function joinBlocks(blocks: { kind: Block["kind"]; write: (step: number) => string }[]) {
  let text = "";
  let step = 0;
  for (const [at, { kind, write }] of blocks.entries()) {
    const last = blocks[at - 1]?.kind;
    step = kind === "number" ? step + 1 : 0;
    if (last) text += isItem(kind) && kind === last ? "\n" : "\n\n";
    text += write(step);
  }
  return text;
}

/** The text that is saved. Read again it means the same, and is written the same. */
export const write = (blocks: Block[]): string =>
  joinBlocks(
    tidy(blocks).map((block) => ({ kind: block.kind, write: (n) => writeBlock(block, n) })),
  );
