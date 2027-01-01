import { expect, test } from "vitest";

import examples from "../../../../../crates/actions/src/size/examples.json";
import { sizeAbove, sizeOf } from "@/features/native-blocks/files/file";
import { isText, wordsOf } from "@/features/native-blocks/files/words-of";

const bytes = (text: string) => new TextEncoder().encode(text);

test("a size reads the same in the app and in the command line", () => {
  for (const [size, says] of examples as [number, string][]) expect(sizeOf(size)).toBe(says);
  expect(sizeAbove(25 * 1024 * 1024 + 1)).toBe("25.1 MB");
  expect(sizeAbove(31 * 1024 * 1024)).toBe("31.0 MB");
});

test("only what the server calls a text is shown as letters", () => {
  expect(isText("text/plain", "Notes.MD")).toBe(true);
  expect(isText("text/plain", "page.html")).toBe(false);
  expect(isText("image/png", "notes.txt")).toBe(false);
});

test("a text keeps its tabs and the lines of any system", () => {
  expect(wordsOf(bytes("a;b\tc\r\nd\re\n<b>"))).toEqual({
    text: "a;b\tc\nd\ne\n<b>",
    isCut: false,
  });
  expect(wordsOf(bytes(""))).toEqual({ text: "", isCut: false });
});

test("what is no text is not shown, whatever it is called", () => {
  expect(wordsOf(new Uint8Array([0x63, 0x61, 0x66, 0xe9]))).toBeUndefined();
  expect(wordsOf(bytes("a\0b"))).toBeUndefined();
  // Also where it only shows at the end.
  expect(wordsOf(bytes(`${"a".repeat(50_000)}\0`))).toBeUndefined();
});

test("a long text ends after 20,000 letters, and never within one", () => {
  const ends = (text: string) => {
    const { text: shown, isCut } = wordsOf(bytes(text))!;
    return [Array.from(shown).length, shown.slice(-2), isCut];
  };
  expect(ends("a".repeat(20_000))).toEqual([20_000, "aa", false]);
  expect(ends("a".repeat(20_001))).toEqual([20_000, "aa", true]);
  expect(ends("\u{1f600}".repeat(20_000))).toEqual([20_000, "\u{1f600}", false]);
  expect(ends("\u{1f600}".repeat(20_001))).toEqual([20_000, "\u{1f600}", true]);
  expect(ends("\r\n".repeat(20_001))).toEqual([20_000, "\n\n", true]);
  // One sign of five parts that would begin before the end and go on after it.
  const family = "\u{1f468}\u200d\u{1f469}\u200d\u{1f467}";
  expect(ends(`${"a".repeat(19_998)}${family}b`)).toEqual([19_998, "aa", true]);
});
