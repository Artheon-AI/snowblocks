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
  // The server tells by the version whether they wrote before somebody was erased.
  expect(p.asked.map((one) => "version" in one && one.version)).toEqual([1]);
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
  // The page with all notes has what is left of any of them.
  expect([p.writing.leftOn(), p.writing.leftOn("contact-2")]).toEqual(["note-1", ""]);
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

test("when the access ends nothing is sent any more, and what nobody has stays kept", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("four"));
  p.refuse({ problems: [{ problem: "forbidden" }] });
  await wait(2_000);
  expect(p.state()).toMatchObject({ problem: "forbidden", isUnsaved: true });
  p.type(add("five"), false);
  p.writing.end();
  expect([...p.kept.values()].join()).toContain("four\\n\\nfive");
  p.refuse(undefined);
  p.type(add("six"));
  await p.leave();
  await wait(10_000);
  expect([p.kept.size, p.asked.length]).toEqual([1, 1]);
});

test("a save that may have arrived is asked again without access, and says that there is none", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.line("loses the request");
  p.type(add("four"));
  await wait(2_000);
  p.line("fine");
  p.refuse({ problems: [{ problem: "forbidden" }] });
  await wait(3_000);
  expect(p.state()).toMatchObject({ problem: "forbidden", isUnsaved: true });
  await p.leave();
  expect([p.writing.needing(), p.writing.wrote("note-1", "text")]).toEqual(["note-1", "four"]);
  // They can write again.
  p.refuse(undefined);
  await wait(10_000);
  expect([s.note()!.version, p.writing.needing(), p.kept.size]).toEqual([2, "", 0]);
});

test("what waited goes out with the version and the operation that it had", async () => {
  const s = writers();
  let p = s.page();
  await p.open();
  p.line("loses the answer");
  p.type(add("four"));
  await wait(2_000);
  const [first] = p.asked;
  p.type(add("five"), false);
  await p.leave();
  await s.other({ text: `zero\n\n${s.note()!.text}` }, false);
  p = p.reload();
  await wait(10_000);
  expect(p.asked[0]).toEqual(first);
  expect(s.note()!.text).toBe("zero\n\none\n\ntwo\n\nthree\n\nfour\n\nfive");
  expect([p.asked.length, p.heard.unsaved, p.kept.size]).toEqual([2, 0, 0]);
});

test("words that nobody sent before a crash go out without anybody opening the note", async () => {
  const s = writers();
  let p = s.page();
  await p.open();
  p.type(add("four"));
  await wait(0);
  p = p.reload(true);
  await wait(1_000);
  expect(s.note()!.text).toMatch(/three\n\nfour$/);
  expect([p.kept.size, p.heard.unsaved]).toEqual([0, 0]);
});

test("nothing that waited goes over a database that went back to a copy meanwhile", async () => {
  const s = writers();
  await s.other({ text: "one\n\ntwo\n\nthree!" });
  let p = s.page();
  await p.open();
  p.type(add("four"));
  await wait(0);
  const kept = p.reload(true);
  kept.writing.end();
  await s.restore({ text: "old" });
  p = kept.reload(true);
  await p.open();
  await wait(20_000);
  expect([p.state().isRestored, s.note()!.text]).toEqual([true, "old"]);
  expect(p.writing.text("note-1", "text")).toMatch(/four$/);
});

test("without room it says so while somebody types, and no longer once it is saved", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.room("none");
  p.type(add("four"));
  await wait(0);
  expect([p.state().isOnlyHere, p.writing.isAtRisk()]).toEqual([true, true]);
  await wait(2_000);
  expect([p.state().isOnlyHere, p.writing.isAtRisk()]).toEqual([false, false]);
});

test("a window whose text another one went on with sends nothing of it", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.type(add("four"));
  p.room("taken");
  await p.leave();
  await wait(20_000);
  expect([s.note()!.version, p.asked.length, p.heard.unsaved]).toEqual([1, 0, 0]);
});

test("a window gives up everything when its person signs out in another one", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  p.writing.load();
  p.room("none");
  p.type(add("four"));
  p.loses();
  await wait(20_000);
  expect([p.sees(), s.note()!.version]).toEqual(["one\n\ntwo\n\nthree", 1]);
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

test("a new note is nowhere until its first letter, and gone when nobody wrote in it", async () => {
  const s = writers(null);
  const p = s.page();
  await p.start("contact-1");
  expect(p.state()).toMatchObject({ isRead: true, isUnborn: true, isUnsaved: false });
  p.name("  ");
  await wait(60_000);
  p.writing.flush();
  expect([p.writing.newOn("contact-1") !== "", p.writing.newOn("contact-1", true)]).toEqual([
    true,
    "",
  ]);
  await p.leave();
  expect([p.writing.newOn("contact-1"), p.asked.length, p.kept.size, p.heard.unsaved]).toEqual([
    ...["", 0, 0, 0],
  ]);
});

test("the first letter saves it with whom it is about, and all that follows belongs to it", async () => {
  const s = writers(null);
  const p = s.page();
  await p.start("contact-1");
  expect(p.writing.say(p.writing.newOn("contact-1"), { about: ["contact-1", "deal-1"] })).toBe(
    true,
  );
  p.line("waits");
  p.name("V");
  await wait(0);
  expect(p.asked).toHaveLength(1);
  p.name("Visit");
  p.type(() => "They like it");
  await wait(3_000);
  expect(p.asked).toHaveLength(1);
  await p.answers();
  await wait(2_000);
  expect(s.note()).toMatchObject({ version: 2, title: "Visit", text: "They like it" });
  expect([s.note()!.about, s.added()]).toEqual([["contact-1", "deal-1"], 1]);
  expect([p.sees(), p.title(), p.heard.unsaved, p.kept.size]).toEqual([
    "They like it",
    "Visit",
    0,
    0,
  ]);
  expect(p.heard.began.map((one) => one.split(" ")[0])).toEqual(["added", "changed"]);
  expect(p.heard.ended.map((one) => one.replace(/ \S+$/, ""))).toEqual(["first 2", "first 3"]);
  expect([p.heard.since, p.writing.say(p.writing.newOn("contact-1"), { about: [] })]).toEqual([
    "",
    false,
  ]);
  // Emptied later it stays.
  p.name("");
  p.type(() => "");
  await p.leave();
  expect(s.note()).toMatchObject({ version: 3, title: "", text: "" });
});

test("a lost answer makes no second note, also after a reload", async () => {
  for (const isCrash of [false, true]) {
    const s = writers(null);
    const p = s.page();
    await p.start("contact-1");
    p.line("loses the answer");
    p.type(() => "A");
    await wait(0);
    p.type(() => "A word\n\nand more");
    await wait(4_000);
    expect(p.state().isUnsaved).toBe(true);
    const again = p.reload(isCrash);
    await wait(12_000);
    expect(s.note()!.text).toBe("A word\n\nand more");
    expect([s.added(), again.heard.unsaved, again.kept.size]).toEqual([1, 0, 0]);
  }
});

test("a new note that was written without a connection is there again and saved later", async () => {
  const s = writers(null);
  const p = s.page();
  p.line("loses the request");
  await p.start("contact-1");
  p.type(() => "On the train");
  await p.leave();
  await wait(5_000);
  const [own] = p.writing.newOn("contact-1", true).split(" ");
  expect([p.state().isUnsaved, p.heard.unsaved]).toEqual([true, 1]);
  const again = p.reload();
  expect(again.writing.newOn("contact-1", true)).toBe(own);
  await wait(20_000);
  expect([s.added(), s.note()!.text]).toEqual([1, "On the train"]);
});

test("words about somebody who was erased go only after their person looked", async () => {
  for (const isBegunBefore of [false, true]) {
    const s = writers(null);
    let p = s.page();
    if (isBegunBefore) p.line("loses the request");
    await p.start("erased-1", "contact-1");
    p.type(() => "What they said");
    await wait(2_000);
    if (isBegunBefore) {
      await p.leave();
      p = p.reload();
      await wait(2_000);
    }
    expect([s.added(), p.state().isLook, p.kept.size]).toEqual([0, true, 1]);
    // Also if they reload in the middle of it.
    await p.leave();
    p = p.reload();
    await wait(20_000);
    expect([s.added(), p.state().isLook, p.writing.needing()]).toEqual([0, true, p.id()]);
    await p.open();
    expect([p.sees(), p.writing.needing()]).toEqual(["What they said", ""]);
    p.writing.looked(p.id());
    await wait(100);
    expect(s.note()).toMatchObject({ text: "What they said", about: ["contact-1"] });
    expect([s.added(), p.kept.size, p.state().isLook]).toEqual([1, 0, false]);
  }
});

test("a new note that waited and mentions somebody who was erased goes only after a look", async () => {
  const s = writers(null);
  let p = s.page();
  p.line("loses the request");
  await p.start("contact-1");
  p.type(() => "With erased-2");
  await p.leave();
  p = p.reload();
  await wait(20_000);
  expect([s.added(), p.state().isLook]).toEqual([0, true]);
});

test("after an erase only the lines of this person wait for a look, and go as they left them", async () => {
  const s = writers("Call", "Ada said\n\ntwo");
  let p = s.page();
  await p.open();
  p.line("loses the request");
  p.type(add("Ada and I"));
  await wait(2_000);
  await s.eraseIn({ text: "Removed contact said\n\ntwo" }, false);
  p = p.reload();
  await p.open();
  await wait(5_000);
  const text = "Removed contact said\n\ntwo";
  expect([p.sees(), p.state().isLook]).toEqual([`${text}\n\nAda and I`, true]);
  expect(p.writing.wrote("note-1", "text")).toBe("Ada and I");
  p = p.reload();
  await p.open();
  await wait(20_000);
  p.type((all) => all.replace("Ada and I", "We both"));
  await wait(20_000);
  expect([s.note()!.text, p.state().isLook]).toEqual([text, true]);
  p.writing.looked("note-1");
  await wait(0);
  expect([s.note()!.text, p.state().isLook, p.kept.size]).toEqual([`${text}\n\nWe both`, false, 0]);
});

test("words that waited are as old as their first letter, whatever the page read since", async () => {
  const s = writers("Call", "Ada said\n\ntwo");
  const erased = "Removed contact said\n\ntwo";
  // The page is closed before anything went out, and reads the note without Ada when it is back.
  let p = s.page();
  await p.open();
  p.type(add("Ada waited"));
  await wait(0);
  await s.eraseIn({ text: erased }, false);
  p = p.reload(true);
  await wait(5_000);
  expect([s.note()!.text, p.state().isLook]).toEqual([erased, true]);
  p.writing.looked("note-1");
  await wait(0);
  expect([s.note()!.text, p.state().isLook]).toEqual([`${erased}\n\nAda waited`, false]);

  // Or it hears of it while they type.
  await p.open();
  p.type(add("Ada again"));
  await s.eraseIn({ text: erased });
  p.type((text) => `${text} and more`);
  await wait(3_000);
  expect([s.note()!.text, p.state().isLook]).toEqual([erased, true]);
  p.writing.looked("note-1");
  await wait(0);
  const then = s.note()!.text;
  expect(then).toContain("Ada again and more");
  // What they write after that is newer than the erase.
  p.type(add("later"));
  await wait(3_000);
  expect([s.note()!.text, p.state().isLook]).toEqual([`${then}\n\nlater`, false]);
});

test("words typed while a new note is on its way are older than an erase after it", async () => {
  const s = writers(null);
  const p = s.page();
  await p.start("contact-1");
  p.line("waits");
  p.type(() => "A");
  await wait(0);
  p.type(() => "Ada waited");
  await s.eraseIn({}, false);
  await p.answers();
  await wait(3_000);
  expect([s.note()!.text, p.state().isLook]).toEqual(["A", true]);
});

test("whoever never stops typing is not asked about somebody erased long before", async () => {
  const s = writers("Call", "Ada said");
  const p = s.page();
  await p.open();
  p.type(add("one"));
  p.line("waits");
  await wait(2_000);
  p.type(add("two"));
  await p.answers();
  await wait(2_000);
  await s.eraseIn({ text: s.note()!.text.replace("Ada", "Removed contact") });
  p.line("waits");
  p.type(add("three"));
  await wait(2_000);
  p.type(add("four"));
  await p.answers();
  await wait(3_000);
  expect(s.note()!.text).toBe("Removed contact said\n\none\n\ntwo\n\nthree\n\nfour");
  expect([p.state().isLook, p.state().isUnsaved]).toEqual([false, false]);
});

test("whom a note is about can change while its first save is on its way", async () => {
  const s = writers(null);
  const p = s.page();
  await p.start("contact-1");
  p.line("waits");
  p.type(() => "W");
  await wait(0);
  p.writing.say(p.writing.newOn("contact-1"), { about: ["company-1"] });
  await p.answers();
  expect(JSON.parse(p.heard.since)).toEqual({ about: ["company-1"] });
});

test("whoever deletes a note waits until its last words are saved", async () => {
  const s = writers();
  const p = s.page();
  await p.open();
  const id = "note-1";
  await p.writing.settled(id);
  p.type(add("four"), false);
  p.line("waits");
  let isSettled = false;
  void p.writing.settled(id).then(() => (isSettled = true));
  await settled();
  p.type(add("five"));
  await p.leave();
  expect(isSettled).toBe(false);
  await p.answers();
  await wait(0);
  expect(isSettled).toBe(true);
  expect(s.note()!.text).toMatch(/four\n\nfive$/);
});

test("a new note stays on the page that somebody sees until a list has it", async () => {
  const s = writers(null);
  const p = s.page();
  const leave = p.writing.visit("contact-1");
  await p.start("contact-1");
  p.type(() => "Closed at once");
  const id = p.writing.newOn("contact-1");
  await p.leave();
  await wait(100);
  expect([s.added(), p.writing.newOn("contact-1", true)]).toEqual([1, id]);
  p.writing.listed([id]);
  expect(p.writing.newOn("contact-1")).toBe("");
  leave();
  expect(p.kept.size).toBe(0);
});

test("only a new note without a letter can be given up without a trace", async () => {
  const s = writers(null);
  const p = s.page();
  await p.start("contact-1");
  p.name(" ");
  expect(p.writing.drop(p.writing.newOn("contact-1"))).toBe(true);
  expect([p.writing.newOn("contact-1"), s.added()]).toEqual(["", 0]);
  await p.start("contact-1");
  // The editor has it, and did not say so yet.
  p.type(() => "V", false);
  expect(p.writing.drop(p.writing.newOn("contact-1"))).toBe(false);
});
