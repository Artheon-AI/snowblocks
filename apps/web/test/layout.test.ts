import { expect, test } from "vitest";

import {
  arranged,
  broughtBack,
  blocksIn,
  dropped,
  fitted,
  idOf,
  moved,
  perform,
  putBack,
  shownLayout,
  type Act,
  type Arranging,
  type Entry,
  type Layout,
  type Places,
} from "../src/sync/layout";
import { advance, newest, type Point, type Snapshot } from "../src/sync/live";
import { workQueue } from "../src/sync/work-queue";
import type { Block, Change, Problem } from "../src/sync/types";
import { saved, savedLayout } from "../src/sync/edits";
import { noWork, type Work } from "../src/sync/work";

const block = (block_id: string): Block => ({
  block_id,
  name: block_id,
  destination: "https://one.example/",
  glyph: null,
  personal: false,
  paint: "blue",
  version: 0,
});
/** "a [f: b c] d" stands for a folder between two blocks. */
const read = (text: string): Entry[] =>
  Array.from(text.matchAll(/\[(\w+): ([^\]]+)\]|\w+/g), ([one, folder_id, inside]) =>
    folder_id
      ? { folder: { folder_id, name: "New folder", paint: null, blocks: inside!.split(" ") } }
      : { block: one },
  );
const say = (entries: Entry[]) =>
  entries
    .map((e) => ("block" in e ? e.block : `[${e.folder.folder_id}: ${e.folder.blocks.join(" ")}]`))
    .join(" ");
/** The same with what is off the rail behind a line, as in "a b | c d". */
const places = (text: string): Places => {
  const [on, off] = text.split("|");
  return { entries: read(on!), off: off?.trim().split(" ").filter(Boolean) ?? [] };
};
const told = ({ entries, off }: Places) => say(entries) + (off.length ? ` | ${off.join(" ")}` : "");
const all = (names: string) => names.split(" ").map(block);

test("a layout is fitted to the installed blocks", () => {
  const fit = (layout: string, blocks: string) => told(fitted(places(layout), all(blocks)));
  expect(fit("", "a b c")).toBe("a b c");
  // New ones come last, in the order they were added. Removed ones are left out.
  expect(fit("c [f: b x] a", "a b c d e")).toBe("c [f: b] a d e");
  expect(fit("a [f: x y] b", "a b")).toBe("a b");
  // Nothing twice, whatever a layout says.
  expect(fit("a [f: a b] b", "a b")).toBe("a [f: b]");
  // What someone took off is not new. Once removed it is not off the rail either.
  expect(fit("b | c x", "a b c d")).toBe("b a d | c");
});

test("every way to arrange the rail does what it says", () => {
  const { entries: rail, ...rest } = places("a b [f: c d e] g");
  const whole = { entries: rail, ...rest };
  const blocks = all("a b c d e g");
  const after = (act: Act) => told(perform(whole, act, blocks)).replace(/[\w-]{36}/, "new");
  expect(after(moved(rail, "b", "up"))).toBe("b a [f: c d e] g");
  expect(after(moved(rail, "b", "down"))).toBe("a [f: c d e] b g");
  expect(after(moved(rail, "f", "up"))).toBe("a [f: c d e] b g");
  expect(after(moved(rail, "f", "last"))).toBe("a b g [f: c d e]");
  expect(after(moved(rail, "g", "first"))).toBe("g a b [f: c d e]");
  expect(after(moved(rail, "e", "up"))).toBe("a b [f: c e d] g");
  expect(after(moved(rail, "c", "last"))).toBe("a b [f: d e c] g");
  expect(after(moved(rail, "d", "out"))).toBe("a b [f: c e] d g");
  expect(after(moved(rail, "a", { into: "f" }))).toBe("b [f: c d e a] g");
  expect(after({ group: "a", onto: undefined, folder: "n" })).toBe("[n: a] b [f: c d e] g");
  expect(after({ group: "d", onto: undefined, folder: "n" })).toBe("a b [f: c e] [n: d] g");
  expect(after({ ungroup: "f" })).toBe("a b c d e g");
  expect(after({ reset: true })).toBe("a b c d e g");
  // At either end nothing is left to do.
  expect(perform(whole, moved(rail, "a", "up"), blocks)).toBe(whole);
  expect(perform(whole, moved(rail, "g", "down"), blocks)).toBe(whole);

  const drop = (id: string, target: string, zone: "before" | "after" | "into") =>
    after(dropped(rail, id, { target, zone }));
  expect(drop("g", "a", "into")).toBe("[new: a g] b [f: c d e]");
  expect(drop("d", "a", "into")).toBe("[new: a d] b [f: c e] g");
  expect(drop("g", "f", "into")).toBe("a b [f: c d e g]");
  expect(drop("g", "d", "before")).toBe("a b [f: c g d e]");
  expect(drop("d", "b", "after")).toBe("a b d [f: c e] g");
  expect(drop("f", "a", "before")).toBe("[f: c d e] a b g");
  const last = places("a [f: b]");
  expect(told(perform(last, moved(last.entries, "b", "out"), all("a b")))).toBe("a b");
});

test("a reset puts what is only this member's last", () => {
  const blocks = all("a b c d").map((b) => ({ ...b, personal: "ac".includes(b.block_id) }));
  const rail = places("c [f: d a] | b");
  expect(told(perform(rail, { reset: true }, blocks))).toBe("b d a c");
  // Until then a new one stands where it was added.
  expect(told(fitted(places(""), blocks))).toBe("a b c d");
});

test("a block goes off the rail and comes back", () => {
  const blocks = all("a b c d e");
  const rail = places("a [f: b c] d | e");
  const on = (from: Places, act: Act) => perform(from, act, blocks);
  expect(told(on(rail, { takeOff: "b" }))).toBe("a [f: c] d | e b");
  // Brought back it stands at the end. A reset brings all of them.
  expect(told(on(rail, { back: "e" }))).toBe("a [f: b c] d e");
  expect(told(on(rail, { reset: true }))).toBe("a b c d e");
  // Done already, or gone from the workspace, it is the very same rail.
  expect(on(rail, { takeOff: "e" })).toBe(rail);
  expect(on(rail, { takeOff: "gone" })).toBe(rail);
  expect(on(rail, { back: "a" })).toBe(rail);
  // Undo puts it where it was, whatever else moved. Nothing else comes back with it.
  for (const id of ["a", "b", "c", "d"])
    expect(told(on(on(rail, { takeOff: id }), putBack(rail.entries, id))), id).toBe(told(rail));
  const undo = putBack(rail.entries, "c");
  expect(told(on(places("[f: d b] a | e c"), undo))).toBe("[f: d b c] a | e");
  expect(told(on(places("a b d | e c"), undo))).toBe("a c b d | e");
  // A folder that went with its last block returns with it.
  const alone = places("a [f: b] c d e");
  const without = on(alone, { takeOff: "b" });
  expect(told(without)).toBe("a c d e | b");
  expect(told(on(without, putBack(alone.entries, "b")))).toBe("a [f: b] c d e");
});

test("several blocks brought back stand in their order, before one that was added meanwhile", () => {
  const rail = places("a [f: b] | c d");
  const on = (from: Places, act: Act) => perform(from, act, all("a b c d new"));
  const acts = broughtBack(rail.entries, ["d", "c"]);
  expect(told(acts.reduce((now, act) => on(now, act), rail))).toBe("a [f: b] d c");
  // The first is saved, and then something new arrives at the end.
  expect(told(on(places("a [f: b] d new | c"), acts[1]!))).toBe("a [f: b] d c new");
  expect(told(on(places("a [f: b] new | d c"), acts[0]!))).toBe("a [f: b] d new | c");
  // An empty rail gets them back too.
  expect(told(on(places("| c"), broughtBack([], ["c"])[0]!))).toBe("c");
});

test("a block taken off on one device while another does something with it", () => {
  const saved = (entries: string, changed = {}) => ({ version: 1, ...places(entries), changed });
  const doing = (act: Act): Arranging => ({
    ...{ id: "mine", state: "waiting", act, saw: {}, version: 0, seen: [] },
  });
  const shown = (layout: Layout, act: Act) => {
    const rail = { acts: [doing(act)], made: ["mine"] };
    return told(shownLayout(layout, rail, all("a b c")));
  };
  // What the other device saved first stays, as with a move.
  expect(shown(saved("c a b", { c: "theirs" }), { takeOff: "c" })).toBe("c a b");
  expect(shown(saved("a b | c", { c: "theirs" }), moved(read("a b c"), "c", "first"))).toBe(
    "a b | c",
  );
  // Anything else goes on top of it, and leaves it off.
  expect(shown(saved("a b | c", { c: "theirs" }), moved(read("a b c"), "b", "first"))).toBe(
    "b a | c",
  );
  expect(shown(saved("b a c", { b: "theirs" }), { takeOff: "c" })).toBe("b a | c");
  // Both took it off, so nothing is left to do or to say.
  const both = saved("a b | c", { c: "theirs" });
  expect(arranged(both, doing({ takeOff: "c" }), [], all("a b c"))).toBe("settled");
  expect(arranged(both, doing({ back: "gone" }), [], all("a b c"))).toBe("target_gone");
  // The place is noted for the other device, also when nobody sees the block.
  const next = arranged(saved("a b c"), doing({ takeOff: "c" }), [], all("a b c"));
  expect(next).toEqual({ ...places("a b | c"), changed: { c: "mine" } });
});

test("an act keeps its meaning on a rail that changed since", () => {
  const act = moved(read("a b c d"), "d", "up");
  const on = (rail: string, blocks: string, one: Act = act) =>
    told(perform(places(rail), one, all(blocks)));
  // In front of c, which is behind b, or behind a once b is gone.
  expect(on("a b c d x", "a b c d x")).toBe("a b d c x");
  expect(on("a c d", "a c d")).toBe("a d c");
  expect(on("a c", "a c")).toBe("a c");
  // The folder it was to go in is gone, so the block stays where it is.
  expect(on("a b", "a b", { place: "a", folder: "f", after: ["b"] })).toBe("a b");
  // Someone put the other block in a folder first. Folders do not go in folders.
  expect(on("a [f: b c]", "a b c", { group: "a", onto: "b", folder: "n" })).toBe("[f: b c a]");
});

/** Nobody renames anything here, see `pending.test.ts`. */
const workspace = { name: "North", version: 0 };

test("an act whose answer was lost is not done twice", async () => {
  let work = noWork;
  const blocks = all("a b c d");
  let snapshot: Snapshot = {
    ...{ position: 0, mark: "0", restored: false },
    blocks,
    layout: { version: 0, entries: [], off: [], changed: {} },
    workspace,
  };
  const sent: Arranging[] = [];
  let outcome: Problem = "unknown";
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: () => Promise.reject(new Error("nobody edits a block here")),
    arrange: (act) => (sent.push(act), Promise.resolve(outcome)),
    // Read again, the list says the same.
    reread: () => Promise.resolve(queue.asking().answered({ ...snapshot, restored: false })),
  });
  const shown = () => told(shownLayout(savedLayout(snapshot, work), work.rail, blocks));
  queue.layouts.act(moved(read("a b c d"), "d", "up"));
  expect(shown()).toBe("a b d c");
  await expect.poll(() => work.rail.acts[0]!.state).toBe("unknown");
  // It was saved. Another device then moved b, and a new list tells of both at once.
  const { id, layout } = sent[0]!;
  const changed = { ...layout!.changed, b: "other" };
  snapshot = {
    ...snapshot,
    position: 2,
    blocks,
    layout: { version: 2, ...places("a d c b"), changed },
  };
  queue.look();
  expect(work.rail.acts, id).toEqual([]);
  expect(shown()).toBe("a d c b");
  expect(sent).toHaveLength(1);

  // The instance goes back to a backup from before the next one. Nobody can tell from
  // its rail whether that one was saved, so the instance is asked the very same again.
  queue.layouts.act(moved(read("a d c b"), "a", "last"));
  await expect.poll(() => work.rail.acts[0]!.state).toBe("unknown");
  // One more waits behind it.
  queue.layouts.act(moved(read("d c b a"), "b", "first"));
  await expect.poll(() => work.rail.acts[0]!.state).toBe("unknown");
  const { answered } = queue.asking();
  snapshot = {
    ...{ position: 1, mark: "1", restored: true },
    ...{ blocks, workspace, layout: { version: 1, ...layout! } },
  };
  outcome = "restored";
  answered(snapshot);
  queue.look();
  await expect.poll(() => work.rail.acts[0]!.state).toBe("refused");
  // The one behind it was made on a rail that is gone, so it is never sent.
  expect(work.rail.acts.map((a) => [a.state, a.problem])).toEqual([["refused", "restored"]]);
  expect(sent).toHaveLength(4);
  const { id: same, version, seen } = sent[1]!;
  for (const again of sent.slice(2)) expect(again).toMatchObject({ id: same, version, seen });
  expect(shown()).toBe("a b d c");
  // Whatever they do next is made from what is there now, and makes up for it.
  queue.layouts.act(moved(read("a b d c"), "c", "first"));
  await expect.poll(() => sent.length).toBe(5);
  expect(sent[4]).toMatchObject({ version: 1, seen: [{ position: 1, mark: "1" }] });
  expect(work.rail.acts).toHaveLength(1);
});

test("a rail waits for the list when an answer names a block off it that is yet to come", async () => {
  let work = noWork;
  let snapshot: Snapshot = {
    ...{ position: 1, mark: "1", restored: false, blocks: all("a b"), workspace },
    layout: { version: 0, entries: [], off: [], changed: {} },
  };
  const sent: Arranging[] = [];
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: () => Promise.reject(new Error("nobody edits a block here")),
    arrange: (act) => (sent.push(act), new Promise(() => {})),
    reread: () => Promise.resolve(),
  });
  // Another device took off a block that was added since. The answer to an earlier request says so.
  const theirs = { version: 3, ...places("a b | c"), changed: { c: "other" } };
  queue.heard({ position: 3, mark: "3", operation_id: "other", layout: theirs });
  queue.layouts.act(moved(read("a b"), "b", "first"));
  expect(sent).toEqual([]);
  snapshot = { ...snapshot, position: 3, mark: "3", blocks: all("a b c"), layout: theirs };
  queue.look();
  await expect.poll(() => sent.length).toBe(1);
  expect(told(sent[0]!.layout!)).toBe("b a | c");
});

test("a block finds its place although another device moved the one in front of it", () => {
  const layout = (entries: string, changed = {}) => ({
    version: 1,
    ...places(entries),
    changed,
  });
  const last: Arranging = {
    ...{
      id: "mine",
      state: "waiting",
      act: dropped(read("a b c d"), "a", { target: "d", zone: "after" }),
    },
    ...{ saw: {}, version: 0, seen: [] },
  };
  const rail = (changed = {}) =>
    told(shownLayout(layout("d a b c", changed), { acts: [last], made: ["mine"] }, all("a b c d")));
  expect(rail({ d: "theirs" })).toBe("d b c a");
  // Nor does it matter to a move to the bottom.
  expect(
    told(perform(places("d a b c"), moved(read("a b c d"), "a", "last"), all("a b c d"))),
  ).toBe("d b c a");
  // The other device moved this very block, so its change stays.
  expect(rail({ a: "theirs" })).toBe("d a b c");
});

/** The same numbers for the same seed, so a failure can be repeated. */
function random(seed: number) {
  let state = seed + 1;
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(from: readonly T[]) => from[below(from.length)] };
}
type State = { blocks: Block[]; layout: Layout };
type Outcome = Change | Problem;
type Saved = { id: string; by: number; position: number; ids: string[]; body: string };
/** One history of the instance. A restore starts another from an earlier position. */
type History = {
  /** `states[n]` is everything after change n. */
  states: State[];
  marks: string[];
  log: Change[];
  ops: Saved[];
};
/** As in `003_blocks.sql`. */
const holds = ({ marks }: History, seen: Point[], version = 0) =>
  seen.every((p) => marks[p.position] === p.mark) &&
  Math.max(0, ...seen.map((p) => p.position)) >= version;
/** What an act is about, by the names under which a layout notes who changed it. */
const aboutOf = (act: Act) =>
  "dress" in act
    ? [`look:${act.dress}`]
    : "place" in act
      ? [act.place]
      : "takeOff" in act
        ? [act.takeOff]
        : "back" in act
          ? [act.back]
          : "group" in act
            ? [act.group, act.folder, act.onto]
            : [];

/**
 * One person on two devices with the product's own queue, and a teammate who adds and
 * removes blocks, while answers and changes come late, twice, in any order or never, and
 * the instance goes back to an earlier copy of itself.
 */
async function play(seed: number) {
  const { below, pick } = random(seed);
  let drawn = 0;
  let instance: History = {
    states: [{ blocks: all("a b c d"), layout: { version: 0, entries: [], off: [], changed: {} } }],
    ...{ marks: ["start"], log: [], ops: [] },
  };
  /** All of them, also those that a restore undid. */
  const every: Saved[] = [];
  let added = 0;
  let restores = 0;
  /** How often a block was taken off the rail, or brought back. */
  let off = 0;
  const now = () => instance.states.at(-1)!;
  function record(state: State, change: object) {
    const { states, marks, log } = instance;
    states.push(state);
    const mark = `mark${String(drawn++)}`;
    marks.push(mark);
    log.push({ position: states.length - 1, mark, ...change } as Change);
  }
  function arrange({ id, version, layout, saw, seen }: Arranging, by: number): Outcome {
    const { states, marks, log, ops } = instance;
    const { blocks, layout: old } = now();
    const again = ops.find((o) => o.id === id);
    const body = JSON.stringify([version, layout]);
    if (again && again.body !== body) return "operation_reused";
    // The newest layout, with the position that belongs to it.
    if (again) {
      const position = old.version;
      return { position, mark: marks[position]!, operation_id: id, layout: old };
    }
    if (!holds(instance, seen, version)) return "restored";
    if (version !== old.version) return "layout_changed";
    const position = states.length;
    const next = { ...layout!, version: position };
    const ids = Object.keys(next.changed).filter((one) => next.changed[one] === id);
    // It undoes nothing that the other device did unseen, and forgets no block that is
    // there. Only a reset is meant to, and is what this person asked for last.
    const why = `seed ${String(seed)}, ${id}`;
    // It names only itself, so that a move made at the same moment goes on top of it.
    if (ids.includes("reset")) expect(ids, why).toEqual(["reset"]);
    else
      for (const one of ids) {
        const last = ops.find((o) => o.id === old.changed[one]);
        if (last && last.by !== by) expect(Object.values(saw), why).toContain(last.id);
      }
    const placed = [...blocksIn(next.entries), ...next.off];
    for (const one of [...blocksIn(old.entries), ...old.off])
      if (blocks.some((b) => b.block_id === one)) expect(placed, why).toContain(one);
    if (next.off.length !== old.off.length) off++;
    const op = { id, by, position, ids, body };
    ops.push(op);
    every.push(op);
    record({ blocks, layout: next }, { operation_id: id, layout: next });
    return log.at(-1)!;
  }

  function device(by: number) {
    let work: Work = noWork;
    const listed = ({ states, marks }: History, seen: Point[] = []): Snapshot => ({
      ...{ position: states.length - 1, mark: marks.at(-1)! },
      ...{ restored: !holds(instance, seen), workspace, ...states.at(-1)! },
    });
    let snapshot = listed(instance);
    type Request = { act: Arranging; outcome?: Outcome; answer: (outcome: Outcome) => void };
    /** Brings the last block that was taken off back to its place. */
    let undo: Act | undefined;
    let requests: Request[] = [];
    let ghosts: Arranging[] = [];
    let reading: { waiting: (() => void)[]; arrive: () => void } | undefined;
    /** The instance told this device of everything up to here, apart from its replies. */
    function covered({ ops }: History, position: number) {
      for (const o of ops) if (o.position <= position) proved.add(o.id);
    }
    function reread() {
      const { seen, answered } = queue.asking();
      expect(seen.length).toBeLessThanOrEqual(50);
      const answer = listed(instance, seen);
      const from = { ...instance, ops: [...instance.ops] };
      const waiting = reading?.waiting ?? [];
      reading = {
        waiting,
        arrive() {
          reading = undefined;
          snapshot = newest(snapshot, answer) as Snapshot;
          if (answer.restored) told = 0;
          answered(answer);
          snapshot = { ...snapshot, restored: false };
          covered(from, answer.position);
          queue.look();
          for (const go of waiting) go();
        },
      };
      return new Promise<void>((resolve) => waiting.push(resolve));
    }
    const queue = workQueue({
      work: () => work,
      update: (change) => void (work = change(work)),
      snapshot: () => snapshot,
      send: () => Promise.reject(new Error("nobody edits a block here")),
      arrange: (act) =>
        new Promise((resolve) => {
          const before = work.history;
          const request: Request = {
            act,
            answer(outcome) {
              requests = requests.filter((r) => r !== request);
              // A rail that goes back behind what it was told would jump.
              if (typeof outcome === "object" && "layout" in outcome && work.history === before)
                told = Math.max(told, outcome.layout!.version);
              resolve(outcome);
            },
          };
          requests.push(request);
        }),
      reread,
    });
    const known = () => saved(snapshot, work);
    const shown = () => shownLayout(savedLayout(snapshot, work), work.rail, known());
    const steps: Record<string, () => void> = {
      act() {
        const { entries: rail, off } = shown();
        const tops = rail.map((e) => ("block" in e ? e.block : e.folder.folder_id));
        const inside = rail.flatMap((e) => ("folder" in e ? e.folder.blocks : []));
        const folders = rail.flatMap((e) => ("folder" in e ? [e.folder.folder_id] : []));
        const id = pick([...tops, ...inside]);
        if (!id) return;
        const isBlock = (one: string) => !folders.includes(one);
        const target = pick([...tops, ...inside])!;
        const flat = !folders.includes(id);
        const zone = pick(["before", "after", "into"] as const)!;
        const into = pick(folders);
        const kind = below(16);
        // A newer act makes up for one that was refused.
        const before = work.rail.acts.filter((a) => a.state === "refused");
        if (kind === 0) queue.layouts.act({ reset: true });
        else if (kind === 1 && into) queue.layouts.act({ ungroup: into });
        else if (kind === 2 && into)
          queue.layouts.act({ dress: into, name: `N${String(below(9))}`, paint: "red" });
        else if (kind === 12 && inside.length + tops.length > folders.length)
          queue.layouts.act({ takeOff: pick([...tops, ...inside].filter(isBlock))! });
        else if (kind > 12) {
          const one = pick(off);
          const last = undo;
          undo = undefined;
          // Some of them where they were before.
          if (last && below(2)) queue.layouts.act(last);
          else if (one) queue.layouts.act({ back: one });
          else if (isBlock(id)) {
            undo = putBack(rail, id);
            queue.layouts.act({ takeOff: id });
          }
        } else if (kind < 7)
          queue.layouts.act(moved(rail, id, pick(["first", "up", "down", "last", "out"])!));
        else if (id !== target && (flat || (zone !== "into" && tops.includes(target))))
          queue.layouts.act(dropped(rail, id, { target, zone }));
        for (const { id } of before) done.add(id);
      },
      arrive() {
        const request = pick(requests.filter((r) => !r.outcome));
        if (request) request.outcome = arrange(request.act, by);
      },
      reply() {
        const request = pick(requests.filter((r) => r.outcome));
        request?.answer(request.outcome!);
      },
      lose() {
        const request = pick(requests);
        if (!request) return;
        if (!request.outcome) ghosts.push(request.act);
        request.answer("unknown");
      },
      /** A request that the page gave up on arrives after all. */
      ghost() {
        const act = ghosts.shift();
        if (act) arrange(act, by);
      },
      /** The page asks for what comes next, and hears the answer now or later. */
      feed() {
        if (!following) {
          const { seen, answered } = queue.asking();
          expect(seen.length).toBeLessThanOrEqual(50);
          const from = { ...instance, ops: [...instance.ops] };
          const { position: after } = snapshot;
          const { layout } = now();
          const position = from.states.length - 1;
          const mark = from.marks.at(-1)!;
          const refused = !holds(from, seen, after);
          // The layout is told once, with the last change of it, and is the newest.
          const changes = from.log
            .slice(after)
            .map((c) =>
              "layout" in c && c.position !== layout.version ? { ...c, layout: null } : c,
            );
          const before = work.history;
          following = () => {
            if (work.history !== before) return;
            const batch = { after, position, mark, role: "viewer" as const, changes };
            const next = refused ? undefined : advance(snapshot, batch);
            if (!next) return void reread();
            snapshot = next;
            answered(batch);
            covered(from, position);
            changes.forEach(queue.applied);
            queue.look();
          };
          if (!below(3)) return;
        }
        const hear = following;
        following = undefined;
        hear();
      },
      retry() {
        const act = work.rail.acts.find((a) => a.state === "unknown");
        if (act) queue.layouts.retry(act.id);
      },
      dismiss() {
        const act = work.rail.acts.find((a) => a.state === "unknown" || a.state === "refused");
        if (!act) return;
        done.add(act.id);
        queue.layouts.discard(act.id);
      },
      read: () => void reread(),
      list: () => reading?.arrive(),
    };
    let following: (() => void) | undefined;
    /** The newest version in any reply. */
    let told = 0;
    const proved = new Set<string>();
    /** Said to the person, given up by them, or without any effect when its turn came. */
    const done = new Set<string>();
    const waiting = new Map<string, Arranging>();
    return {
      steps,
      shown,
      settled: () =>
        work.rail.acts.every((a) => a.state === "refused") &&
        snapshot.position === instance.states.length - 1 &&
        holds(instance, [snapshot, ...work.seen]),
      check(why: string) {
        // Every block that this device knows of, and none of them twice.
        const { entries, off } = shown();
        const ids = [...blocksIn(entries), ...off];
        const blocks = known().map((b) => b.block_id);
        expect(ids.toSorted(), why).toEqual(blocks.toSorted());
        const layout = savedLayout(snapshot, work);
        expect(layout.version, `${why}: the rail went back`).toBeGreaterThanOrEqual(told);
        const refused = work.rail.acts.filter((a) => a.state === "refused");
        // Said once, however many there were.
        expect(refused.length, why).toBeLessThanOrEqual(1);
        const rail = fitted(layout, known());
        const there = new Set([...rail.entries.map(idOf), ...blocksIn(rail.entries)]);
        const canDo = (act: Act) =>
          "takeOff" in act ||
          ("back" in act && rail.off.includes(act.back)) ||
          ("place" in act ? [act.place, act.folder] : aboutOf(act))
            .map((one) => one?.replace("look:", ""))
            .every((one) => !one || there.has(one) || ("group" in act && one === act.folder));
        for (const act of work.rail.acts) if (act.state !== "refused") waiting.set(act.id, act);
        for (const { id, act, problem, saw } of refused) {
          waiting.delete(id);
          if (done.has(id)) continue;
          done.add(id);
          said++;
          const reason = `${why}: ${id} ${JSON.stringify(act)} was refused as ${problem!}`;
          if (problem === "restored") {
            expect(restores, reason).toBeGreaterThan(0);
            // A lost copy of it can still arrive after this list, and then the feed says so.
            const told = instance.ops.filter((o) => o.position <= snapshot.position);
            expect(
              told.map((o) => o.id),
              reason,
            ).not.toContain(id);
          } else if (!holds(instance, work.seen)) {
            // The page has yet to hear of a restore, and takes what is gone for a change.
            expect(restores, reason).toBeGreaterThan(0);
          } else if (problem === "target_gone") expect(canDo(act), reason).toBe(false);
          else {
            expect(problem, reason).toBe("changed_elsewhere");
            const others = every.filter((o) => o.by !== by && !Object.values(saw).includes(o.id));
            const same = others.some((o) => o.ids.some((one) => aboutOf(act).includes(one)));
            expect("ungroup" in act ? others.length > 0 : same, reason).toBe(true);
          }
        }
        // What the person did is saved, on its way, or they were told why not. A reply alone
        // is not enough, because the instance may have gone back since.
        for (const [id, { act, saw, layout: sent, unsaved }] of waiting) {
          if (work.rail.acts.some((a) => a.id === id)) continue;
          const last = (one: string) => every.find((o) => o.id === layout.changed[one]);
          const isNews = (one: string) =>
            (last(one)?.by ?? by) !== by && last(one)!.id !== saw[one];
          // What the other device moved since does not say where a block goes.
          const next =
            "place" in act && act.after !== "last"
              ? { ...act, after: act.after.filter((one) => !isNews(one)) }
              : act;
          const isSo =
            (canDo(act) && [act, next].some((one) => perform(rail, one, known()) === rail)) ||
            // One that may have been saved, with another reset since, did what they asked for.
            ("reset" in act && !!sent && !unsaved && isNews("reset"));
          if (proved.has(id) || done.has(id) || refused.length || isSo) waiting.delete(id);
        }
      },
      end(why: string) {
        for (const id of waiting.keys())
          expect(
            instance.ops.map((o) => o.id),
            `${why}: ${id} was lost unseen`,
          ).toContain(id);
      },
    };
  }
  let said = 0;
  const devices = [device(0), device(1)];
  const steps: Record<string, () => void> = {
    add() {
      const { blocks, layout } = now();
      if (blocks.length > 7) return;
      const one = block(`n${String(added++)}`);
      record({ blocks: [...blocks, one], layout }, { operation_id: one.block_id, block: one });
    },
    remove() {
      const { blocks, layout } = now();
      const gone = pick(blocks);
      if (!gone || blocks.length < 3) return;
      const left = blocks.filter((b) => b !== gone);
      record({ blocks: left, layout }, { operation_id: "r", removed: gone.block_id });
    },
    /** Others then change things past the position a page is at. Nobody tells the page. */
    restore() {
      const { states, marks, log, ops } = instance;
      const position = states.length - 2 - below(4);
      if (position < 0 || below(2)) return;
      restores++;
      instance = {
        ...{ states: states.slice(0, position + 1), marks: marks.slice(0, position + 1) },
        ...{ log: log.slice(0, position), ops: ops.filter((o) => o.position <= position) },
      };
      for (let i = below(4); i; i--) steps[below(2) ? "add" : "remove"]!();
    },
  };
  async function step(name: string, one = pick(devices)!) {
    (steps[name] ?? one.steps[name]!)();
    for (let i = 0; i < 16; i++) await Promise.resolve();
    for (const each of devices) each.check(`seed ${String(seed)}, after ${name}`);
  }
  const usual = ["act", "arrive", "reply", "feed", "list"];
  const rare = ["add", "remove", "lose", "ghost", "retry", "dismiss", "read", "restore"];
  for (let i = 0; i < 70; i++) await step(pick([...usual, ...usual, ...usual, ...rare])!);
  for (let i = 0; !devices.every((d) => d.settled()); i++) {
    expect(i, `seed ${String(seed)} never settles`).toBeLessThan(200);
    for (const each of devices)
      for (const name of ["retry", "arrive", "reply", "list", "feed"]) await step(name, each);
  }
  const { layout, blocks } = now();
  for (const each of devices) {
    each.end(`seed ${String(seed)}`);
    expect(each.shown(), `seed ${String(seed)}`).toEqual(fitted(layout, blocks));
  }
  return { saved: instance.ops.length, said, restores, off };
}

/** Others once in a while, as `VITE_SEEDS=1000-50000`. */
const [from, to] = ((import.meta.env.VITE_SEEDS as string | undefined) ?? "0-1000")
  .split("-")
  .map(Number) as [number, number];
test("two devices end up with one rail, and nothing done on either is lost unseen", async () => {
  const total = { saved: 0, said: 0, restores: 0, off: 0 };
  for (let seed = from; seed < to; seed++) {
    const end = await play(seed);
    total.saved += end.saved;
    total.said += end.said;
    total.restores += end.restores;
    total.off += end.off;
  }
  // The sequences are of no use unless all of it happens often.
  expect(total.saved).toBeGreaterThan(2000);
  expect(total.said).toBeGreaterThan(200);
  expect(total.restores).toBeGreaterThan(300);
  expect(total.off).toBeGreaterThan(300);
}, 600_000);
