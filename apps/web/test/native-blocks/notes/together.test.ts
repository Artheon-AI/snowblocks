import { expect, test } from "vitest";

import { byLines } from "@/features/native-blocks/notes/together";
import { write } from "@/features/native-blocks/notes/write";
import { byValue, type Choice, type Own } from "@/sync/records/together";
import merges from "../../../../../crates/actions/src/note/merges.json";
import { generate } from "./generated";
import { mergeThere } from "./server";
import { writeTogether } from "./write-together";

const from = (text: string, mine = text): Own => ({ base: text, saved: text, mine });

test("a line of mine and a line of theirs both count, and only mine is sent", () => {
  const own = byLines.heard(
    from("one\n\ntwo\n\nthree", "one\n\ntwo\n\nthree mine"),
    "zero\n\none\n\ntwo!\n\nthree",
  );
  expect(own.mine).toBe("zero\n\none\n\ntwo!\n\nthree mine");
  expect(byLines.questions(own)).toEqual([]);
  expect(byLines.sending(own)).toMatchObject({
    saw: "zero\n\none\n\ntwo!\n\nthree",
    want: "zero\n\none\n\ntwo!\n\nthree mine",
  });
});

test("the same line is a question, mine stays under the hands, and all else is saved", () => {
  let own = byLines.heard(from("- a\n- b", "- a mine\n- b"), "- a theirs\n- b");
  expect(own.mine).toBe("- a mine\n- b");
  const question = { line: 0, saved: "- a theirs", mine: "- a mine" };
  expect(byLines.questions(own)).toEqual([question]);
  expect(byLines.sending(own)).toBeUndefined();
  // They go on in that line and in another one.
  own = { ...own, mine: "- a mine, and more\n- b\n- c" };
  const sent = byLines.sending(own)!;
  expect(sent.want).toBe("- a theirs\n- b\n- c");
  own = byLines.answered({ ...own, mine: "- a mine, and more!\n- b\n- c" }, sent, sent.want, []);
  expect(byLines.sending(own)).toBeUndefined();
  expect(byLines.questions(own)).toEqual([{ ...question, mine: "- a mine, and more!" }]);
  const after = (choice: Choice) => {
    const next = byLines.choose(own, 0, choice);
    expect(byLines.questions(next)).toEqual([]);
    return [next.mine, byLines.sending(next)?.want];
  };
  expect(after("saved")).toEqual(["- a theirs\n- b\n- c", undefined]);
  const mine = "- a mine, and more!\n- b\n- c";
  expect(after("mine")).toEqual([mine, mine]);
  const both = "- a theirs\n- a mine, and more!\n- b\n- c";
  expect(after("both")).toEqual([both, both]);
});

test("one of them took the line out", () => {
  const gone = byLines.heard(from("a\n\nb\n\nc", "a\n\nb mine\n\nc"), "a\n\nc");
  expect(gone.mine).toBe("a\n\nb mine\n\nc");
  expect(byLines.questions(gone)).toEqual([{ line: 1, saved: undefined, mine: "b mine" }]);
  expect(byLines.sending(gone)).toBeUndefined();
  expect(byLines.choose(gone, 0, "saved").mine).toBe("a\n\nc");
  expect(byLines.sending(byLines.choose(gone, 0, "mine"))?.want).toBe("a\n\nb mine\n\nc");
  const taken = byLines.heard(from("a\n\nb\n\nc", "a\n\nc"), "a\n\nb theirs\n\nc");
  expect(taken.mine).toBe("a\n\nc");
  expect(byLines.questions(taken)).toEqual([{ line: 1, saved: "b theirs", mine: undefined }]);
  expect(byLines.choose(taken, 0, "saved").mine).toBe("a\n\nb theirs\n\nc");
  expect(byLines.sending(byLines.choose(taken, 0, "mine"))?.want).toBe("a\n\nc");
});

test("the server of these tests puts texts together as the real one does", () => {
  for (const { texts, ...merged } of merges)
    expect(mergeThere(...(texts as [string, string, string])), texts.join(" / ")).toEqual(merged);
});

test("the server met somebody else first, and what I typed since goes on", () => {
  const before = from("a\n\nb", "a mine\n\nb");
  const sent = byLines.sending(before)!;
  const there = mergeThere(sent.saw, "a theirs\n\nb\n\nc", sent.want);
  const own = byLines.answered(
    { ...before, mine: "a mine!\n\nb\n\nd" },
    sent,
    there.text,
    there.conflicts,
  );
  expect(own.mine).toBe("a mine!\n\nb\n\nc\n\nd");
  expect(byLines.questions(own)).toEqual([{ line: 0, saved: "a theirs", mine: "a mine!" }]);
  // The same for a line that I had taken out.
  const out = byLines.sending(from("a\n\nb", "b"))!;
  const other = mergeThere("a\n\nb", "a theirs\n\nb", out.want);
  const next = byLines.answered(from("a\n\nb", "b more"), out, other.text, other.conflicts);
  expect(byLines.questions(next)).toEqual([{ line: 0, saved: "a theirs", mine: undefined }]);
  expect(next.mine).toBe("b more");
});

test("the server kept another line where an empty one was, and mine is not lost", () => {
  const before = from("a\n\nb", "a\nmine\nb");
  const sent = byLines.sending(before)!;
  const there = mergeThere(sent.saw, "a\ntheirs\nb", sent.want);
  expect(there.text).toBe("a\ntheirs\nb");
  const own = byLines.answered(before, sent, there.text, there.conflicts);
  expect(own.mine).toContain("mine");
  expect(own.mine).toContain("theirs");
});

test("what I wrote is no news to me, and the same from both asks nothing", () => {
  const own = from("a", "a\n\nhello");
  const sent = byLines.sending(own)!;
  const later = byLines.answered({ ...own, mine: "a\n\nhello world" }, sent, sent.want, []);
  expect(later.mine).toBe("a\n\nhello world");
  expect(byLines.questions(later)).toEqual([]);
  const same = byLines.heard(from("a\nb", "a\nB"), "a\nB");
  expect(byLines.questions(same)).toEqual([]);
  expect(byLines.sending(same)).toBeUndefined();
});

test("a title is one value", () => {
  const title = byValue((text) => text.trim().replace(/\s+/g, " "));
  expect(title.sending(from("Call", "Call "))).toBeUndefined();
  expect(title.sending(from("Call", "Call  me"))).toEqual({
    saw: "Call",
    want: "Call me",
    base: "Call me",
  });
  expect(title.heard(from("Call"), "Theirs").mine).toBe("Theirs");
  const own = title.heard(from("Call", "Mine"), "Theirs");
  expect(title.questions(own)).toHaveLength(1);
  expect(title.sending(own)).toBeUndefined();
  expect(title.sending(title.choose(own, 0, "mine"))?.want).toBe("Mine");
  expect(title.choose(own, 0, "saved")).toEqual(from("Theirs"));
});

test("with nobody else nothing changes, whatever the text is", () => {
  for (let seed = 0; seed < 1_500; seed++) {
    const [text, mine] = [generate(seed), generate(seed + 90_000)].map((one) =>
      write(one.blocks()),
    ) as [string, string];
    const own = from(text, mine);
    expect(byLines.heard(own, text).mine, `${seed}`).toBe(mine);
    expect(byLines.sending(own)?.want ?? text, `${seed}`).toBe(mine);
    const theirs = byLines.heard(from(text), mine);
    expect(theirs, `${seed}`).toEqual(from(mine));
  }
});

/** All that went wrong, the shortest story first. */
function wrong(takesAll: boolean) {
  const all: string[] = [];
  for (let seed = 0; seed < 400; seed++)
    try {
      writeTogether(seed, takesAll);
    } catch (error) {
      all.push(String(error));
    }
  return { count: all.length, shortest: all.sort((one, two) => one.length - two.length)[0] };
}
const none = { count: 0, shortest: undefined };
test("whoever writes at once keeps every word, once, with lost and late answers", () => {
  expect(wrong(true)).toEqual(none);
});
test("only what somebody gave up is gone", () => {
  expect(wrong(false)).toEqual(none);
});

test.each([
  ["Yes", "Yes\n\nYes", "Yes"],
  ["Yes\n\nNo", "Yes\n\nNo\n\nYes", "Yes"],
  ["a\nb\na", "a\nb\na", ""],
  ["a\n\nb", "b\n\na", ""],
  ["a", "new\na", "new"],
])("what somebody wrote in %j as %j is only %j", (saved, mine, wrote) => {
  expect(byLines.wrote({ base: saved, saved, mine })).toBe(wrote);
});
