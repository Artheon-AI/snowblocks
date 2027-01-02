/** Made-up texts, the same ones for the same number. */
import type { Block, Kind, Piece } from "@/features/native-blocks/notes/format";

/** A number from 0 up to 1, from a seed. */
export function chances(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

const id = "019b7000-1111-7222-8333-444455556666";
/** What could be read as a sign, and what stands around it. */
const bits = [
  ...Array.from("*[]()\\@#-•.`_|<>!:/ \t1 aé漢😀\u00a0"),
  ...[
    "**",
    "***",
    "****",
    "](",
    "@[",
    "- ",
    "* ",
    "# ",
    "### ",
    "1. ",
    "12) ",
    "123. ",
    "[ ] ",
    "[x] ",
  ],
  ...["https://", "http://a.example", "https://b.example/x_(y)?q=1*2", "mailto:a@b.example"],
  ...["c.example", "www.", "tel:1", "javascript:alert(1)", `@[contact:${id}]`, "word", "  ", "\\*"],
];
const links = [
  "https://a.example/x",
  "mailto:a@b.example",
  "tel:+431234",
  "https://a.example/(b)\\",
];
const kinds: Kind[] = ["paragraph", "heading", "subheading", "bullet", "number", "tick"];

export function generate(seed: number) {
  const chance = chances(seed);
  const pick = <One>(from: readonly One[]) => from[Math.floor(chance() * from.length)]!;
  const some = <One>(most: number, make: () => One) =>
    Array.from({ length: Math.floor(chance() * (most + 1)) }, make);
  const letters = (most: number) => some(most, () => pick(bits)).join("");
  const piece = (): Piece => {
    const looks = { bold: chance() < 0.3, italic: chance() < 0.3 };
    if (chance() < 0.1) return { mention: pick(["contact", "company", "deal", "member"]), id };
    const text = letters(4);
    if (chance() < 0.2) return { text, link: pick(links), ...looks };
    return chance() < 0.1 ? { text: links[0]!, link: links[0]!, ...looks } : { text, ...looks };
  };
  return {
    /** Something that an editor could hold. */
    blocks: (): Block[] =>
      some(6, () => ({
        kind: pick(kinds),
        done: chance() < 0.5,
        lines: some(3, () => some(5, piece)),
      })),
    /** Something that anybody could send. */
    text: () => some(8, () => letters(8)).join(pick(["\n", "\n\n", "\r\n", "\n  "])),
  };
}
