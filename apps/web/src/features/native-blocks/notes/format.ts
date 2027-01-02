/**
 * The text of a note: what it can mean. `crates/actions/src/note/format.md` has the
 * rules, and `examples.json` beside it has them as a table that the server reads as well.
 */
export type Kind = "paragraph" | "heading" | "subheading" | "bullet" | "number" | "tick";
export const whom = ["contact", "company", "deal", "member"] as const;
export type Mention = { mention: (typeof whom)[number]; id: string };
type Looks = { bold?: boolean; italic?: boolean };
export type Words = { text: string; link?: string } & Looks;
/** Letters that look the same, or somebody who is mentioned. */
export type Piece = Words | (Mention & Looks);
/** What stands between two breaks. */
export type Line = Piece[];
/** Only a tick box is done or not. */
export type Block = { kind: Kind; lines: Line[]; done?: boolean };

export const isMention = (piece: Piece): piece is Mention & Looks => "mention" in piece;
export const isItem = (kind: Kind) => kind === "bullet" || kind === "number" || kind === "tick";

/** What may have a backslash before it that says: this is a letter. */
export const isSign = (letter: string | undefined) =>
  letter !== undefined && /^[!-/:-@[-`{-~•]/.test(letter);
export const isSpace = (letter: string | undefined) => letter === " " || letter === "\t";

/** Ways to end a line that some programs use. */
export const breaks = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/;
/** No letter at all, and a database takes not all of them. */
// oxlint-disable-next-line no-control-regex
export const noLetters = /[\0-\u0008\u000e-\u001f\u007f]/g;

const marks: { kind: Kind; pattern: RegExp }[] = [
  { kind: "heading", pattern: /^##?(?:[ \t]+|$)/ },
  { kind: "subheading", pattern: /^###(?:[ \t]+|$)/ },
  { kind: "tick", pattern: /^(?:[-*] )?\[([ xX])\](?:[ \t]+|$)/ },
  { kind: "bullet", pattern: /^(?:[-•](?:[ \t]+|$)|\*[ \t]+)/ },
  { kind: "number", pattern: /^[0-9]{1,2}[.)](?:[ \t]+|$)/ },
];
/** What a line begins with, and how long that is. */
export function markOf(line: string) {
  for (const { kind, pattern } of marks) {
    const [mark, box] = pattern.exec(line) ?? [];
    if (mark !== undefined) return { kind, length: mark.length, ...(box && { done: box !== " " }) };
  }
  return undefined;
}

/** What stands between words, in any script. An address has none of it. */
export const gaps =
  /[\0- \u007f\u0085\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]/;
export const longest = 2_000;
/** Letters and digits of any script, with hyphens and dots. */
const host = /^[^\0-,/:-@[-`{-\u007f]+$/;
/** Where a link may lead, or nothing if it may not. An address without its beginning gets one. */
export function addressOf(written: string): string | undefined {
  if (gaps.test(written) || lengthOf(written) > longest) return undefined;
  if (/^(?:https?:\/\/|mailto:|tel:)./i.test(written)) return written;
  const [name] = /^[^/:?#]*/.exec(written)!;
  const labels = name.split(".");
  const isHost = host.test(name) && labels.length > 1 && labels.every(Boolean);
  const link = `https://${written}`;
  return isHost &&
    lengthOf(link) <= longest &&
    /^(?::[0-9]+)?(?:[/?#]|$)/.test(written.slice(name.length))
    ? link
    : undefined;
}
const mailbox = /^[^\s@/:?#]+@[^\s@/:?#]+$/;
/** The same for what somebody types where an address is asked for, which can be that of a person. */
export const typedAddress = (typed: string) =>
  addressOf(mailbox.test(typed) ? `mailto:${typed}` : typed);
/** Half a letter cannot be sent. */
export const wellFormed = (text: string) => text.replace(/\p{Surrogate}/gu, "\ufffd");
/** How many characters it has, counted as the server counts them. */
export const lengthOf = (text: string) =>
  text.replace(/[\ud800-\udbff][\udc00-\udfff]/g, ".").length;
