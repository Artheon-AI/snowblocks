import { expect, test } from "vitest";

import { byLines } from "@/features/native-blocks/notes/together";
import type { Own } from "@/sync/records/together";
import { chances } from "./generated";
import { mergeThere } from "./server";

const linesOf = (text: string) => text.split("\n").filter(Boolean);
const count = (text: string, line: string) => linesOf(text).filter((one) => one === line).length;

/** Two people change one line each of a text in which most lines say the same as another one. */
function both(seed: number) {
  const chance = chances(seed);
  const upTo = (most: number) => Math.floor(chance() * most);
  const pick = (from: string) => from[upTo(from.length)]!;
  const begin = Array.from({ length: 1 + upTo(6) }, () => pick("abc"));
  const edited = () => {
    const how = chance();
    const line = how < 0.2 ? [] : [pick("abcxy")];
    return begin.toSpliced(upTo(begin.length), how < 0.7 ? 1 : 0, ...line);
  };
  const [saw, theirs, mine] = [begin, edited(), edited()].map((lines) => lines.join("\n\n")) as [
    string,
    string,
    string,
  ];
  const own: Own = { base: saw, saved: saw, mine };
  const sent = byLines.sending(own);
  return sent && { saw, theirs, mine, own, sent, there: mergeThere(saw, theirs, mine) };
}
const all = Array.from({ length: 2_000 }, (_, seed) => both(seed)).filter((one) => !!one);

test("among lines that say the same, each question is about the one that the server kept", () => {
  for (const { saw, theirs, mine, own, sent, there } of all) {
    const now = byLines.answered(own, sent, there.text, there.conflicts);
    const asked = byLines.questions(now).map(({ saved, mine }) => [saved, mine]);
    const open = there.conflicts.map(({ saved, want }) => [saved, want]);
    expect(asked, [saw, theirs, mine].map(linesOf).join(" / ")).toEqual(open);
  }
});

test("among lines that say the same, none goes without the answer, and all else asks nothing", () => {
  for (const { saw, theirs, mine, own, sent, there } of all) {
    const missed = byLines.missed!(sent, there.text);
    const now = byLines.answered(own, sent, there.text, missed);
    const story = [saw, theirs, mine, there.text].map(linesOf).join(" / ");
    if (there.text === mine) expect([now.mine, missed], story).toEqual([mine, []]);
    for (const line of "abcxy") {
      const gone = Math.max(0, count(saw, line) - count(theirs, line));
      expect(count(now.mine, line), story).toBeGreaterThanOrEqual(count(mine, line) - gone);
    }
  }
});

test("choosing mine puts it where theirs stood, also if another line says the same", () => {
  const text = "one\n\ntwo\n\nthree";
  const own: Own = { base: text, saved: text, mine: "one\n\none\n\nthree" };
  const sent = byLines.sending(own)!;
  const there = mergeThere(text, "one\n\ntheirs\n\nthree", sent.want);
  const now = byLines.answered(own, sent, there.text, there.conflicts);
  expect(byLines.questions(now)).toEqual([{ line: 1, saved: "theirs", mine: "one" }]);
  expect(byLines.sending(byLines.choose(now, 0, "mine"))?.want).toBe("one\n\none\n\nthree");
});

test("a line that waits for an answer does not move the place of another one", () => {
  // Theirs took out the first line while I changed it, and then changed the last one as I did.
  let own: Own = { base: "a\n\nb\n\nc", saved: "a\n\nb\n\nc", mine: "a mine\n\nb\n\nb" };
  own = byLines.heard(own, "b\n\nc");
  const sent = byLines.sending(own)!;
  expect(sent.want).toBe("b\n\nb");
  const there = mergeThere(sent.saw, "b\n\ntheirs", sent.want);
  own = byLines.answered(own, sent, there.text, there.conflicts);
  expect(own.mine).toBe("a mine\n\nb\n\nb");
  expect(byLines.questions(own)).toEqual([
    { line: 0, saved: undefined, mine: "a mine" },
    { line: 2, saved: "theirs", mine: "b" },
  ]);
});
