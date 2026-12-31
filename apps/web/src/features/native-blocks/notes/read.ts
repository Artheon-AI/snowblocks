/** How a text is read. `format.md` beside the examples of the server says why. */
import {
  addressOf,
  breaks,
  isItem,
  isSign,
  isSpace,
  longest,
  markOf,
  noLetters,
  wellFormed,
  type Block,
  type Line,
  type Mention,
} from "./format";
import { tidy } from "./tidy";

/** How many round brackets an address may have open. Without an end to it a long text takes long. */
const deepest = 32;

type Token = { letters: string; link?: string } | { stars: number; link?: string } | Mention;
/** Somebody who is mentioned, from here on. */
export const mentioned =
  /@\[(contact|company|deal|member):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\]/iy;

/** The address that begins here, and where it ends. */
function readAddress(line: string, from: number) {
  let address = "";
  let depth = 0;
  for (let at = from; at < line.length && address.length <= 2 * longest; at++) {
    const letter = line[at]!;
    if (letter === ")" && !depth) {
      const link = addressOf(address);
      return link === undefined ? undefined : { link, end: at + 1 };
    }
    if (letter === "\\" && /[()\\]/.test(line[at + 1] ?? "")) address += line[++at]!;
    else {
      if (isSpace(letter)) return undefined;
      depth += letter === "(" ? 1 : letter === ")" ? -1 : 0;
      if (depth > deepest) return undefined;
      address += letter;
    }
  }
  return undefined;
}
/** A link that begins at this bracket. */
function readLink(line: string, from: number) {
  let hasWords = false;
  for (let at = from + 1; at < line.length; at++) {
    const letter = line[at]!;
    if (letter === "[") return undefined;
    if (letter === "]") {
      const address = hasWords && line[at + 1] === "(" ? readAddress(line, at + 2) : undefined;
      return address && { words: line.slice(from + 1, at), ...address };
    }
    if (letter === "\\" && isSign(line[at + 1])) {
      hasWords = true;
      at++;
    } else if (letter !== "*" && !isSpace(letter)) hasWords = true;
  }
  return undefined;
}

function tokensOf(line: string, link?: string): Token[] {
  const tokens: Token[] = [];
  const say = (letters: string) => {
    const last = tokens.at(-1);
    if (last && "letters" in last && last.link === link) last.letters += letters;
    else tokens.push({ letters, ...(link && { link }) });
  };
  let at = 0;
  while (at < line.length) {
    const letter = line[at]!;
    if (letter === "\\" && isSign(line[at + 1])) {
      say(line[at + 1]!);
      at += 2;
      continue;
    }
    if (letter === "*") {
      const [run] = /^\*+/.exec(line.slice(at))!;
      if (run.length > 3) say(run);
      else tokens.push({ stars: run.length, ...(link && { link }) });
      at += run.length;
      continue;
    }
    if (!link && letter === "@") {
      mentioned.lastIndex = at;
      const [all, kind = "", id = ""] = mentioned.exec(line) ?? [];
      if (all) {
        const mention = kind.toLowerCase() as Mention["mention"];
        tokens.push({ mention, id: id.toLowerCase() });
        at += all.length;
        continue;
      }
    }
    const found = !link && letter === "[" ? readLink(line, at) : undefined;
    if (found) {
      tokens.push(...tokensOf(found.words, found.link));
      at = found.end;
      continue;
    }
    say(letter);
    at++;
  }
  return tokens;
}

/** For each run of stars what it begins or ends. The others are letters. */
function pairsOf(tokens: Token[], size: 1 | 2): Set<number> {
  const paired = new Set<number>();
  let open: number | undefined;
  for (const [at, token] of tokens.entries()) {
    if (!("stars" in token) || (token.stars !== size && token.stars !== 3)) continue;
    const [before, after] = [tokens[at - 1], tokens[at + 1]];
    // The end of a line is like a space.
    const isAfterWord = before && (!("letters" in before) || !isSpace(before.letters.at(-1)));
    const isBeforeWord = after && (!("letters" in after) || !isSpace(after.letters[0]));
    if (open !== undefined && isAfterWord) {
      paired.add(open).add(at);
      open = undefined;
    } else if (isBeforeWord) open = at;
  }
  return paired;
}

/** The letters of one line with what they look like, not tidy yet. */
export function readLine(line: string): Line {
  const tokens = tokensOf(line);
  const [bolds, italics] = [pairsOf(tokens, 2), pairsOf(tokens, 1)];
  const looks = { bold: false, italic: false };
  const pieces: Line = [];
  for (const [at, token] of tokens.entries()) {
    if (!("stars" in token)) {
      if ("letters" in token) {
        const { letters: text, link } = token;
        pieces.push({ text, ...(link && { link }), ...looks });
      } else pieces.push({ ...token, ...looks });
      continue;
    }
    const [bold, italic] = [bolds.has(at), italics.has(at)];
    const left = token.stars - (bold ? 2 : 0) - (italic ? 1 : 0);
    const link = token.link && { link: token.link };
    const isEnd = (bold && looks.bold) || (italic && looks.italic);
    // What is left over stands outside of what begins or ends here.
    if (left && !isEnd) pieces.push({ text: "*".repeat(left), ...link, ...looks });
    if (bold) looks.bold = !looks.bold;
    if (italic) looks.italic = !looks.italic;
    if (left && isEnd) pieces.push({ text: "*".repeat(left), ...link, ...looks });
  }
  return pieces;
}

/** What a text means. Nothing is refused: what is no format of ours is letters. */
export function read(text: string): Block[] {
  const blocks: Block[] = [];
  /** What the next line can go on with. */
  let open: Block | undefined;
  for (const raw of wellFormed(text).split(breaks)) {
    const line = raw.replace(noLetters, "");
    if (/^[ \t]*$/.test(line)) {
      open = undefined;
      continue;
    }
    const mark = markOf(line);
    if (mark) {
      const { length, ...rest } = mark;
      open = { ...rest, lines: [readLine(line.slice(length))] };
      blocks.push(open);
      if (!isItem(open.kind)) open = undefined;
    } else if (open && (open.kind === "paragraph" || isSpace(line[0])))
      open.lines.push(readLine(line));
    else {
      open = { kind: "paragraph", lines: [readLine(line)] };
      blocks.push(open);
    }
  }
  return tidy(blocks);
}
