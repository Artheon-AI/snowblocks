import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { chances } from "../native-blocks/notes/generated";
import { settled, wait } from "./page";
import { writers } from "./writers";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] }));
afterEach(() => void vi.useRealTimers());
const add = (line: string) => (text: string) => `${text}\n\n${line}`;

test("a text is saved two seconds after the last key, with its title and once", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.name("Call with Félix");
  await wait(1_900);
  p.type(add("four"));
  await wait(1_900);
  expect([p.asked.length, p.heard.unsaved]).toEqual([0, 1]);
  await wait(100);
  expect(p.asked).toHaveLength(1);
  expect(s.note()).toMatchObject({ version: 2, title: "Call with Félix" });
  expect(s.note()!.text).toBe("one\n\ntwo\n\nthree\n\nfour");
  expect([p.heard.unsaved, p.kept.size, p.state().isUnsaved]).toEqual([0, 0, false]);
  await wait(60_000);
  expect(p.asked).toHaveLength(1);
});

test("whoever leaves in the middle of a word loses nothing, also of what nobody told yet", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("half a wo"), false);
  await p.leave();
  expect(s.note()!.text).toMatch(/half a wo$/);
});

test("what others save comes in while somebody types", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type((text) => text.replace("two", "two and mo"));
  await s.other({ text: "one!\n\ntwo\n\nthree" });
  expect(p.sees()).toBe("one!\n\ntwo and mo\n\nthree");
  p.type((text) => text.replace("mo", "more"));
  await wait(2_000);
  expect(s.note()!.text).toBe("one!\n\ntwo and more\n\nthree");
  expect(p.questions()).toEqual([]);
});

test("nothing changes under a letter that takes several keys", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.composing(true);
  await s.other({ text: "zero\n\none\n\ntwo\n\nthree" });
  await wait(1_000);
  expect(p.sees()).toBe("one\n\ntwo\n\nthree");
  p.type((text) => text.replace("two", "twó"));
  p.composing(false);
  await wait(2_500);
  expect(p.sees()).toBe("zero\n\none\n\ntwó\n\nthree");
  expect(s.note()!.text).toBe(p.sees());
});

test("after a lost answer the same request goes again, and what came since goes later", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("four"));
  p.line("loses the answer");
  await wait(2_000);
  expect(s.note()!.version).toBe(2);
  p.type(add("five"));
  await s.other({ text: `${s.note()!.text}\n\ntheirs` });
  await wait(3_000);
  expect(p.state().isUnsaved).toBe(true);
  expect(new Set(p.asked.map((one) => JSON.stringify(one))).size).toBe(1);
  p.line("fine");
  await wait(10_000);
  expect(p.state()).toMatchObject({ isUnsaved: false, questions: {} });
  const all = ["one", "two", "three", "four", "theirs", "five"];
  expect(p.sees().split("\n\n").toSorted()).toEqual(all.toSorted());
  expect(s.note()!.text).toBe(p.sees());
});

test("without a connection it says so, and all of it goes out later", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.line("loses the request");
  p.type(add("four"));
  expect(p.state().isUnsaved).toBe(false);
  await wait(2_000);
  expect(p.state().isUnsaved).toBe(true);
  p.type(add("five"));
  await wait(30_000);
  await s.other({ text: "one\n\ntwo\n\nthree and a half" });
  p.line("fine");
  await p.news();
  await wait(2_000);
  expect(s.note()!.text).toBe("one\n\ntwo\n\nthree and a half\n\nfour\n\nfive");
  expect([p.sees(), p.state().isUnsaved]).toEqual([s.note()!.text, false]);
});

test("a disputed line waits while everything else is saved, and each answer counts", async () => {
  for (const choice of ["saved", "mine", "both"] as const) {
    const s = writers();
    let p = s.page();
    await p.open();
    p.type((text) => text.replace("two", "two mine"));
    await s.other({ text: "one\n\ntwo theirs\n\nthree" });
    p.type((text) => text.replace("three", "three more"));
    await wait(2_000);
    expect(s.note()!.text).toBe("one\n\ntwo theirs\n\nthree more");
    const question = { line: 1, saved: "two theirs", mine: "two mine" };
    expect(p.questions()).toEqual([question]);
    // It is not saved, but nothing is wrong either.
    expect([p.heard.unsaved, p.state().isUnsaved]).toEqual([1, false]);
    p = p.reload();
    await p.open();
    expect(p.questions()).toEqual([question]);
    p.type((text) => text.replace("mine", "mine still"));
    p.choose(choice);
    await wait(2_000);
    const line = {
      saved: "two theirs",
      mine: "two mine still",
      both: "two theirs\n\ntwo mine still",
    };
    expect(s.note()!.text).toBe(`one\n\n${line[choice]}\n\nthree more`);
    expect([p.sees(), p.questions(), p.heard.unsaved]).toEqual([s.note()!.text, [], 0]);
  }
});

test("two titles are a question that does not hold the text back", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.name("Mine");
  p.type(add("four"));
  await s.other({ title: "Theirs" }, false);
  await wait(4_000);
  expect(s.note()).toMatchObject({ title: "Theirs", text: "one\n\ntwo\n\nthree\n\nfour" });
  expect(p.state().questions.title).toEqual([{ line: 0, saved: "Theirs", mine: "Mine" }]);
  expect(p.asked).toHaveLength(2);
  p.choose("mine", "title");
  await wait(0);
  expect(s.note()!.title).toBe("Mine");
  expect(p.state().questions).toEqual({});
});

test("a title that the server refuses does not hold the text back", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.name("x".repeat(500));
  p.type(add("four"));
  await wait(2_000);
  expect(s.note()).toMatchObject({ title: "Call", text: "one\n\ntwo\n\nthree\n\nfour" });
  expect(p.state().refused).toEqual({ title: "invalid" });
  await wait(20_000);
  expect(p.asked).toHaveLength(2);
  p.name("Short");
  await wait(2_000);
  expect([s.note()!.title, p.state().refused]).toEqual(["Short", {}]);
});

test("after a reload what was on its way is asked about first", async () => {
  const s = writers();
  let p = s.page();
  await p.open();
  p.type(add("four"));
  p.line("loses the answer");
  await wait(2_000);
  const [first] = p.asked;
  p.type(add("five"));
  p = p.reload();
  await p.open();
  expect(p.sees()).toBe("one\n\ntwo\n\nthree\n\nfour\n\nfive");
  expect(p.asked[0]).toEqual(first);
  await wait(3_000);
  expect(s.note()!.text).toBe("one\n\ntwo\n\nthree\n\nfour\n\nfive");
  expect(p.kept.size).toBe(0);
});

test("nobody meets themselves after a crash with a save on its way", async () => {
  const s = writers();
  let p = s.page();
  await p.open();
  p.type((text) => text.replace("two", "two mine"));
  p.line("loses the answer");
  await wait(2_000);
  const [first] = p.asked;
  p = p.reload(true);
  await p.open();
  expect(p.asked[0]).toEqual(first);
  p.type((text) => text.replace("mine", "mine and more"));
  await wait(3_000);
  expect(p.questions()).toEqual([]);
  expect(s.note()!.text).toBe("one\n\ntwo mine and more\n\nthree");
});

test("a note in the trash takes nothing, and all of it once it is back", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("four"));
  await s.other({ trashed_at: "today" });
  await wait(5_000);
  expect(p.state()).toMatchObject({ problem: "trashed", isUnsaved: true });
  expect(p.asked).toEqual([]);
  // Its page shows no note any more, but still what they wrote in it.
  await p.leave();
  expect(p.writing.leftOn("contact-1")).toBe("note-1");
  expect(p.writing.wrote("note-1", "text")).toBe("four");
  await s.other({ trashed_at: undefined });
  await wait(2_000);
  expect(p.writing.leftOn("contact-1")).toBe("");
  expect(s.note()!.text).toMatch(/four$/);
  expect(p.state().isUnsaved).toBe(false);
});

test("of an erased note only what this person wrote is left", async () => {
  const s = writers();
  let p = s.page();
  await p.open();
  p.type(add("four"));
  await s.erase();
  const isLeft = () => {
    expect(p.state()).toMatchObject({ isGone: true });
    expect(p.writing.leftOn("contact-1")).toBe("note-1");
    expect([p.writing.text("note-1", "text"), p.title()]).toEqual(["four", ""]);
    expect(JSON.stringify([...p.kept])).not.toContain("three");
  };
  await wait(300);
  isLeft();
  p = p.reload();
  await p.open();
  isLeft();
  p.writing.discard("note-1");
  await wait(300);
  expect([p.heard.unsaved, p.kept.size, p.asked.length]).toEqual([0, 0, 0]);
});

test("after the database went back nothing is sent before its person chose", async () => {
  for (const choice of ["saved", "mine"] as const) {
    const s = writers();
    const [p, reader] = [s.page(), s.page()];
    await p.open();
    await reader.open();
    p.type(add("four"));
    p.line("waits");
    await wait(2_000);
    await s.restore({ text: "old" });
    expect([p.state().isRestored, reader.state().isRestored]).toEqual([true, false]);
    expect([p.sees(), reader.sees()]).toEqual(["one\n\ntwo\n\nthree\n\nfour", "old"]);
    await p.answers();
    await wait(20_000);
    expect(s.note()!.text).toBe("old");
    p.writing.chooseAll("note-1", choice);
    await wait(2_000);
    expect(s.note()!.text).toBe(choice === "saved" ? "old" : "one\n\ntwo\n\nthree\n\nfour");
    expect([p.sees(), p.state().isRestored]).toEqual([s.note()!.text, false]);
  }
});

test("when the access ends, what nobody has is handed over and nothing is kept or sent", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("four"));
  p.refuse({ problems: [{ problem: "forbidden" }] });
  await wait(2_000);
  expect(p.state()).toMatchObject({ problem: "forbidden", isUnsaved: true });
  expect(p.writing.end(false).map(({ own }) => own.text!.mine)).toEqual([p.sees()]);
  p.refuse(undefined);
  p.type(add("five"));
  await p.leave();
  await wait(10_000);
  expect([p.kept.size, p.asked.length]).toEqual([0, 1]);
});

/** Two people and an agent in one note, with everything that goes wrong with a connection. */
async function minute(seed: number) {
  const chance = chances(seed);
  const pick = <One>(all: One[]) => all[Math.floor(chance() * all.length)]!;
  const s = writers("Call", "one\n\ntwo\n\nthree");
  const people = [s.page(), s.page()];
  for (const one of people) await one.open();
  const words: string[] = [];
  for (let step = 0; step < 50; step++) {
    const at = chance() < 0.5 ? 0 : 1;
    const one = people[at]!;
    const how = chance();
    // Each has lines of their own, so nobody is asked anything.
    if (how < 0.6) {
      const word = `w${String(step)}${"ab"[at]!}`;
      words.push(word);
      const own = one
        .sees()
        .split("\n\n")
        .filter((line) => line.startsWith("w") && line.endsWith("ab"[at]!));
      const last = own.at(-1);
      one.type((text) =>
        last && chance() < 0.7 ? text.replace(last, `${last} ${word}`) : `${text}\n\n${word}`,
      );
    } else if (how < 0.75) one.line(pick(["loses the request", "loses the answer", "waits"]));
    else if (how < 0.9) await one.answers();
    else if (how < 0.93) {
      await one.leave();
      await one.open();
    } else if (how < 0.96) {
      people[at] = one.reload();
      await people[at].open();
    } else {
      const word = `w${String(step)}c`;
      words.push(word);
      await s.other({ text: `${word}\n\n${s.note()!.text}` });
    }
    await wait(pick([100, 700, 2_500]));
    if (chance() < 0.4) await s.news();
  }
  for (let round = 0; round < 6; round++) {
    for (const one of people) await one.answers();
    await wait(10_000);
    await s.news();
  }
  const text = s.note()!.text;
  const there = text.split(/\s+/).filter((word) => /^w\d/.test(word));
  expect(there.toSorted(), `seed ${String(seed)}\n${text}`).toEqual(words.toSorted());
  for (const one of people) {
    expect([one.sees(), one.questions(), one.heard.unsaved], String(seed)).toEqual([text, [], 0]);
    expect(one.kept.size).toBe(0);
  }
  await settled();
}
test("every word of everybody is there once, whatever happens to the connection", async () => {
  for (let seed = 0; seed < 150; seed++) await minute(seed);
});
