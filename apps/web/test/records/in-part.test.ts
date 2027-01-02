import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { createRecords } from "../../src/sync/records/records";
import type { EditField, Field, Query, RecordData } from "../../src/sync/records/types";
import { settled, wait } from "./page";

beforeEach(() => void vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] }));
afterEach(() => void vi.useRealTimers());

const about = { needed: false, made: false, operators: [] };
const line = { type: "text", longest: 400, lines: false } as const;
const fields: Field[] = [
  { field: "title", name: "Title", ...about, ...line },
  { field: "body", name: "Body", ...about, type: "text", longest: 50_000, lines: true },
  {
    ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact"], most: 50 },
  },
];
type Letter = { version: number; title?: string; body?: string; about?: object[] };
const letters: Query = { kind: "letter" };
const at = (column: string) => ({ kind: "letter", id: "one", column });
const LONG = `${"Snow in the morning. ".repeat(20)}End.`;

/**
 * A kind that the product does not have. A list has only the first words of its long text, and a
 * read has all of it.
 */
async function open(first: Partial<Letter> = {}) {
  let revision = 1;
  let letter: Letter = { version: 1, title: "Winter", body: LONG, ...first };
  const others = [
    { kind: "company", id: "berg", version: 1, name: "Berg" },
    { kind: "contact", id: "ada", version: 1, name: "Ada Holm" },
  ] as RecordData[];
  const second = { kind: "letter", id: "two", version: 1, name: "Rain", body: "Rain." };
  const whole = () =>
    ({ kind: "letter", id: "one", name: letter.title ?? "Untitled", ...letter }) as RecordData;
  const short = (of: object) => {
    const { body, ...record } = of as RecordData & Letter;
    return { ...record, partial: true, ...(body && { excerpt: body.slice(0, 20) }) } as RecordData;
  };
  const point = () => ({ revision, mark: String(revision), linked: [], people: [] });
  const asked = {
    read: [] as string[][],
    short: [] as string[][],
    save: [] as EditField[][],
    change: [] as EditField[][],
  };
  let held: (() => void)[] | undefined;
  const nothing = () => Promise.resolve(undefined);
  const save = (edits: EditField[]) => {
    revision++;
    letter = { ...letter, version: letter.version + 1 };
    for (const { field, want } of edits)
      if (field !== "about") letter = { ...letter, [field]: want ?? undefined };
    return { version: letter.version, revision, mark: String(revision) };
  };
  const records = createRecords(
    [{ name: "letter", links: ["about"] }, { name: "company" }, { name: "contact" }],
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{ add: nothing, move: nothing, undo: nothing, erase: nothing, run: nothing },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        option: nothing,
        field: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        put: nothing,
      },
      history: nothing,
      list({ kind }) {
        const all =
          kind === "letter"
            ? [whole(), second].map(short)
            : others.filter((one) => one.kind === kind);
        const list = { count: all.length, records: all, next: null, depends_on: [kind] };
        return Promise.resolve({ ...point(), ...list });
      },
      async read(ids, isShort) {
        asked.read.push(ids);
        if (isShort) asked.short.push(ids);
        const all = [whole(), second as RecordData, ...others].filter(({ id }) => ids.includes(id));
        const records = isShort
          ? all.map((one) => (one.kind === "letter" ? short(one) : one))
          : all;
        const answer = { ...point(), records };
        if (held) await new Promise<void>((go) => held!.push(go));
        return answer;
      },
      save(_, __, ___, edits) {
        asked.save.push(edits);
        return Promise.resolve(save(edits));
      },
      change(_, all) {
        asked.change.push(...all.map(({ edit }) => edit));
        return Promise.resolve(save(all[0]!.edit));
      },
      fields: (kind) => Promise.resolve(kind === "letter" ? fields : []),
    },
    { restored: () => {}, unsaved: () => {} },
  );
  await records.learn("letter");
  const list = records.list(letters);
  list.show();
  await wait(0);
  asked.read = [];
  return {
    ...{ records, asked, list },
    text: () => (records.get("one") as RecordData & Letter).body,
    excerpt: () => (records.get("one") as RecordData & { excerpt?: string }).excerpt,
    /** A colleague changes it, and the page hears of that. */
    async other(change: Partial<Letter>) {
      const asked = records.point()!;
      letter = { ...letter, ...change, version: letter.version + 1 };
      revision++;
      const changed = [{ kind: "letter", id: "one" }];
      const news = { revision, mark: String(revision), known: true, changed, many: [] };
      records.hear(asked, news);
      await settled();
    },
    hold: () => void (held = []),
    async release() {
      const all = held!;
      held = undefined;
      all.forEach((go) => go());
      await settled();
    },
  };
}

test("the first words are not the text, and whoever needs the text gets all of it", async () => {
  const p = await open();
  expect([p.excerpt(), p.text()]).toEqual(["Snow in the morning.", undefined]);
  expect(p.records.lacks(at("body"))).toBe(true);
  // An empty title is one, and nothing that is left out.
  expect(p.records.lacks(at("title"))).toBe(false);
  // A list needs no more than it has.
  p.records.show(["one"]);
  await settled();
  expect(p.asked.read).toEqual([]);
  const leave = p.records.showWhole(["one"]);
  await settled();
  expect(p.asked.read).toEqual([["one"]]);
  expect(p.records.cell(at("body")).text).toBe(LONG);
  expect(p.records.lacks(at("body"))).toBe(false);
  leave();
});

test("whoever only looks at one gets no more than its first words, also after a change", async () => {
  const p = await open();
  p.records.show(["one"]);
  p.records.showWhole(["two"]);
  await settled();
  p.asked.read = [];
  await p.other({ body: "Thaw in the evening, and rain." });
  expect([p.excerpt(), p.text()]).toEqual(["Thaw in the evening,", undefined]);
  expect([p.asked.read, p.asked.short]).toEqual([[["one"]], [["one"]]]);
  // From the moment that somebody opens it, the text is there.
  p.records.showWhole(["one"]);
  await settled();
  expect(p.text()).toBe("Thaw in the evening, and rain.");
  expect(p.asked.short).toEqual([["one"]]);
});

test("a list that is asked again does not take the text away", async () => {
  const p = await open();
  p.records.showWhole(["one"]);
  await settled();
  p.list.retry();
  p.list.hear(["letter"]);
  await wait(20_000);
  expect(p.text()).toBe(LONG);
  // And it still has the first words for the list.
  expect(p.excerpt()).toBe("Snow in the morning.");
  expect(p.records.get("one")).not.toHaveProperty("partial");
});

test("what a colleague writes reaches an open one, whatever the list says before", async () => {
  const p = await open();
  p.records.showWhole(["one"]);
  await settled();
  p.hold();
  await p.other({ title: "Spring", body: "Thaw in the evening, and rain." });
  await wait(20_000);
  // The list has the new first words by now. Until the text is read, it is the one from before.
  expect(p.text()).toBe(LONG);
  expect(p.records.cell(at("title")).text).toBe("Winter");
  await p.release();
  expect(p.records.cell(at("body")).text).toBe("Thaw in the evening, and rain.");
  expect(p.records.cell(at("title")).text).toBe("Spring");
});

test("what a colleague writes reaches one that is there only in part", async () => {
  const p = await open();
  await p.other({ title: "Spring", body: "Thaw." });
  await wait(20_000);
  expect(p.records.called("one")).toBe("Spring");
  expect(p.excerpt()).toBe("Thaw.");
});

test("a text that somebody edits is read in full first", async () => {
  const p = await open();
  p.hold();
  // They go on after what is there, and leave before anybody knows what that is.
  p.records.type(at("body"), " More.", true);
  await settled();
  expect(p.asked.read).toEqual([["one"]]);
  expect(p.records.cell(at("body"))).toMatchObject({ text: " More.", state: "typing" });
  await p.release();
  expect(p.records.cell(at("body")).text).toBe(`${LONG} More.`);
  p.records.leave(at("body"));
  await settled();
  expect(p.asked.save).toEqual([[{ field: "body", saw: LONG, want: `${LONG} More.` }]]);
});

test("nobody saves over a text that they have not seen", async () => {
  const p = await open();
  p.hold();
  p.records.type(at("body"), "Mine", true);
  p.records.leave(at("body"));
  await settled();
  expect(p.asked.save).toEqual([]);
  await p.release();
  // They thought that it was empty, so they are asked.
  expect(p.asked.save).toEqual([]);
  expect(p.records.cell(at("body"))).toMatchObject({
    text: "Mine",
    saved: LONG,
    state: "conflict",
  });
});

test("emptying a text that is not there yet empties all of it", async () => {
  const p = await open();
  p.records.set(at("body"), "");
  await settled();
  expect(p.asked.save).toEqual([[{ field: "body", saw: LONG, want: null }]]);
});

test("a title is changed without the text, and the same for several at once", async () => {
  const p = await open();
  p.hold();
  p.records.set(at("title"), "Autumn");
  await settled();
  expect(p.asked.save).toEqual([[{ field: "title", saw: "Winter", want: "Autumn" }]]);
  await p.release();
  const q = await open();
  q.records.editAll(["one", "two"], at("body"), "Short");
  await settled();
  expect(q.asked.change).toEqual([
    [{ field: "body", saw: LONG, want: "Short" }],
    [{ field: "body", saw: "Rain.", want: "Short" }],
  ]);
});

test("a link to several kinds is saved with the kind that it leads to", async () => {
  const p = await open({ about: [{ kind: "company", id: "berg" }] });
  await p.records.find("contact", "");
  expect(p.records.cell(at("about")).text).toBe("berg");
  p.records.set(at("about*"), "berg\nada");
  await settled();
  expect(p.asked.save).toEqual([
    [{ field: "about", saw: null, want: { kind: "contact", id: "ada" } }],
  ]);
  // One that is there stays as it is, whether or not somebody says its kind.
  p.records.set(at("about*"), "berg");
  await settled();
  expect(p.asked.save).toHaveLength(1);
});
