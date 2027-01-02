import { expect, it } from "vitest";

import type { Block, Piece } from "@/features/native-blocks/notes/format";
import { read } from "@/features/native-blocks/notes/read";
import { tidy } from "@/features/native-blocks/notes/tidy";
import { write } from "@/features/native-blocks/notes/write";
import examples from "../../../../../crates/actions/src/note/examples.json";
import { generate } from "./generated";

it("reads what it wrote, and writes it the same", () => {
  for (let seed = 0; seed < 2_000; seed++) {
    const blocks = tidy(generate(seed).blocks());
    const text = write(blocks);
    expect(read(text), `${String(seed)}: ${JSON.stringify(text)}`).toEqual(blocks);
    expect(write(read(text))).toBe(text);
  }
});

it("settles any text in one pass", () => {
  for (let seed = 0; seed < 2_000; seed++) {
    const text = generate(seed).text();
    const once = write(read(text));
    expect(write(read(once)), JSON.stringify(text)).toBe(once);
    expect(read(once), JSON.stringify(text)).toEqual(read(text));
  }
});

type Shown = string | Piece;
type Example = { about: string; text: string; means: Shown[]; written?: string };
/** Letters without a format are only a string there. */
const short = (blocks: Block[]) =>
  blocks.map((block) => ({
    ...block,
    lines: block.lines.map((line) =>
      line.map((piece) =>
        "text" in piece && Object.keys(piece).length === 1 ? piece.text : piece,
      ),
    ),
  }));

it.each(examples.read as unknown as Example[])("reads $about", ({ text, means, written }) => {
  expect(short(read(text))).toEqual(means);
  expect(write(read(text))).toBe(written ?? text);
  expect(short(read(written ?? text))).toEqual(means);
});

it("keeps all the letters when adding the scheme would make a link too long", () => {
  const text = `[Label](a.example/${"x".repeat(1986)})`;
  expect(short(read(text))).toEqual([{ kind: "paragraph", lines: [[text]] }]);
});
