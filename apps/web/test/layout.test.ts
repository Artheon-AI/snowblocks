import { expect, test } from "vitest";

import {
  blocksIn,
  dropped,
  fitted,
  moved,
  perform,
  shownLayout,
  type Act,
  type Arranging,
  type Entry,
  type Layout,
} from "../src/components/station/layout";
import { newest, type Snapshot } from "../src/components/station/live";
import {
  noWork,
  saved,
  savedLayout,
  workQueue,
  type Block,
  type Change,
  type Problem,
  type Work,
} from "../src/components/station/pending";

const block = (block_id: string): Block => ({
  block_id,
  name: block_id,
  destination: "https://one.example/",
  glyph: null,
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
const all = (names: string) => names.split(" ").map(block);

test("a layout is fitted to the installed blocks", () => {
  const fit = (layout: string, blocks: string) => say(fitted(read(layout), all(blocks)));
  expect(fit("", "a b c")).toBe("a b c");
  // New ones come last, in the order they were added. Removed ones are left out.
  expect(fit("c [f: b x] a", "a b c d e")).toBe("c [f: b] a d e");
  expect(fit("a [f: x y] b", "a b")).toBe("a b");
  // Nothing twice, whatever a layout says.
  expect(fit("a [f: a b] b", "a b")).toBe("a [f: b]");
});

test("every way to arrange the rail does what it says", () => {
  const rail = read("a b [f: c d e] g");
  const blocks = all("a b c d e g");
  const after = (act: Act) => say(perform(rail, act, blocks)).replace(/[\w-]{36}/, "new");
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
  expect(perform(rail, moved(rail, "a", "up"), blocks)).toBe(rail);
  expect(perform(rail, moved(rail, "g", "down"), blocks)).toBe(rail);

  const drop = (id: string, target: string, zone: "before" | "after" | "into") =>
    after(dropped(rail, id, { target, zone }));
  expect(drop("g", "a", "into")).toBe("[new: a g] b [f: c d e]");
  expect(drop("d", "a", "into")).toBe("[new: a d] b [f: c e] g");
  expect(drop("g", "f", "into")).toBe("a b [f: c d e g]");
  expect(drop("g", "d", "before")).toBe("a b [f: c g d e]");
  expect(drop("d", "b", "after")).toBe("a b d [f: c e] g");
  expect(drop("f", "a", "before")).toBe("[f: c d e] a b g");
  const last = read("a [f: b]");
  expect(say(perform(last, moved(last, "b", "out"), all("a b")))).toBe("a b");
});

test("an act keeps its meaning on a rail that changed since", () => {
  const act = moved(read("a b c d"), "d", "up");
  const on = (rail: string, blocks: string, one: Act = act) =>
    say(perform(read(rail), one, all(blocks)));
  // In front of c, which is behind b, or behind a once b is gone.
  expect(on("a b c d x", "a b c d x")).toBe("a b d c x");
  expect(on("a c d", "a c d")).toBe("a d c");
  expect(on("a c", "a c")).toBe("a c");
  // The folder it was to go in is gone, so the block stays where it is.
  expect(on("a b", "a b", { place: "a", folder: "f", after: ["b"] })).toBe("a b");
  // Someone put the other block in a folder first. Folders do not go in folders.
  expect(on("a [f: b c]", "a b c", { group: "a", onto: "b", folder: "n" })).toBe("[f: b c a]");
});

test("an act whose answer was lost is not done twice", async () => {
  let work = noWork;
  const blocks = all("a b c d");
  let snapshot: Snapshot = {
    ...{ position: 0, mark: "0", restored: false },
    blocks,
    layout: { version: 0, entries: [], changed: {} },
  };
  const sent: Arranging[] = [];
  let outcome: Problem = "unknown";
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: () => Promise.reject(new Error("nobody edits a block here")),
    arrange: (act) => (sent.push(act), Promise.resolve(outcome)),
    reread: () => Promise.resolve(),
  });
  const shown = () => say(shownLayout(savedLayout(snapshot, work), work.rail, blocks));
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
    layout: { version: 2, entries: read("a d c b"), changed },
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
    ...{ blocks, layout: { version: 1, ...layout! } },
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

test("a block finds its place although another device moved the one in front of it", () => {
  const layout = (entries: string, changed = {}) => ({
    version: 1,
    entries: read(entries),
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
    say(shownLayout(layout("d a b c", changed), { acts: [last], made: ["mine"] }, all("a b c d")));
  expect(rail({ d: "theirs" })).toBe("d b c a");
  // Nor does it matter to a move to the bottom.
  expect(say(perform(read("d a b c"), moved(read("a b c d"), "a", "last"), all("a b c d")))).toBe(
    "d b c a",
  );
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

/**
 * One person on two devices with the product's own queue, and a teammate who adds and
 * removes blocks, while answers and changes come late, twice, in any order or never.
 */
async function play(seed: number) {
  const { below, pick } = random(seed);
  const states: State[] = [
    { blocks: all("a b c d"), layout: { version: 0, entries: [], changed: {} } },
  ];
  const log: Change[] = [];
  const ops: Saved[] = [];
  let added = 0;
  const now = () => states.at(-1)!;
  function record(state: State, change: object) {
    states.push(state);
    const position = states.length - 1;
    log.push({ position, mark: String(position), ...change } as Change);
  }
  function arrange({ id, version, layout, saw }: Arranging, by: number): Outcome {
    const { blocks, layout: old } = now();
    const again = ops.find((o) => o.id === id);
    const body = JSON.stringify([version, layout]);
    if (again && again.body !== body) return "operation_reused";
    if (again) {
      const { position } = again;
      return { position, mark: String(position), operation_id: id, layout: old };
    }
    if (version !== old.version) return "layout_changed";
    const position = states.length;
    const next = { ...layout!, version: position };
    const ids = Object.keys(next.changed).filter((one) => next.changed[one] === id);
    // It undoes nothing that the other device did unseen, and forgets no block that is there.
    const why = `seed ${String(seed)}, ${id}`;
    for (const one of ids) {
      const last = ops.find((o) => o.id === old.changed[one]);
      if (last && last.by !== by) expect(Object.values(saw), why).toContain(last.id);
    }
    const placed = blocksIn(next.entries);
    for (const one of blocksIn(old.entries))
      if (blocks.some((b) => b.block_id === one)) expect(placed, why).toContain(one);
    ops.push({ id, by, position, ids, body });
    record({ blocks, layout: next }, { operation_id: id, layout: next });
    return log.at(-1)!;
  }

  function device(by: number) {
    let work: Work = noWork;
    const at = (position: number) => ({ position, mark: String(position), restored: false });
    let snapshot: Snapshot = { ...at(0), ...states[0]! };
    type Request = { act: Arranging; outcome?: Outcome; answer: (outcome: Outcome) => void };
    let requests: Request[] = [];
    let ghosts: Arranging[] = [];
    let reading: { waiting: (() => void)[]; arrive: () => void } | undefined;
    function reread() {
      const answer: Snapshot = { ...at(states.length - 1), ...now() };
      const { answered } = queue.asking();
      const waiting = reading?.waiting ?? [];
      reading = {
        waiting,
        arrive() {
          reading = undefined;
          answered(answer);
          snapshot = newest(snapshot, answer) as Snapshot;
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
          const request: Request = {
            act,
            answer(outcome) {
              requests = requests.filter((r) => r !== request);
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
        const rail = shown();
        const tops = rail.map((e) => ("block" in e ? e.block : e.folder.folder_id));
        const inside = rail.flatMap((e) => ("folder" in e ? e.folder.blocks : []));
        const folders = rail.flatMap((e) => ("folder" in e ? [e.folder.folder_id] : []));
        const id = pick([...tops, ...inside]);
        if (!id) return;
        const target = pick([...tops, ...inside])!;
        const flat = !folders.includes(id);
        const zone = pick(["before", "after", "into"] as const)!;
        const into = pick(folders);
        const kind = below(12);
        if (kind === 0) queue.layouts.act({ reset: true });
        else if (kind === 1 && into) queue.layouts.act({ ungroup: into });
        else if (kind === 2 && into)
          queue.layouts.act({ dress: into, name: `N${String(below(9))}`, paint: "red" });
        else if (kind < 7)
          queue.layouts.act(moved(rail, id, pick(["first", "up", "down", "last", "out"])!));
        else if (id !== target && (flat || (zone !== "into" && tops.includes(target))))
          queue.layouts.act(dropped(rail, id, { target, zone }));
      },
      arrive() {
        const request = pick(requests.filter((r) => !r.outcome));
        if (request) request.outcome = arrange(request.act, by);
      },
      reply() {
        const request = pick(requests.filter((r) => r.outcome));
        request?.answer(request.outcome!);
        const outcome = request?.outcome;
        if (typeof outcome === "object" && "layout" in outcome) told = outcome.layout!.version;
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
      feed() {
        const change = log[snapshot.position];
        if (!change) return;
        const { position } = change;
        // Whichever change tells of the layout, it is always the newest one.
        const layout = "layout" in change ? now().layout : snapshot.layout;
        const { answered } = queue.asking();
        snapshot = { ...at(position), blocks: states[position]!.blocks, layout };
        answered(snapshot);
        queue.applied("layout" in change ? { ...change, layout } : change);
        queue.look();
      },
      retry() {
        const act = work.rail.acts.find((a) => a.state === "unknown");
        if (act) queue.layouts.retry(act.id);
      },
      dismiss() {
        const act = work.rail.acts.find((a) => a.state === "unknown");
        if (!act) return;
        dismissed.add(act.id);
        queue.layouts.discard(act.id);
      },
      read: () => void reread(),
      list: () => reading?.arrive(),
    };
    /** The version in the last answer. A rail that goes back behind it would jump. */
    let told = 0;
    const dismissed = new Set<string>();
    const waiting = new Map<string, Arranging>();
    return {
      steps,
      shown,
      settled: () => !work.rail.acts.length && snapshot.position === states.length - 1,
      check(why: string) {
        // Every block that this device knows of, and none of them twice.
        const ids = shown().flatMap((e) => ("block" in e ? [e.block] : e.folder.blocks));
        const blocks = known().map((b) => b.block_id);
        expect(ids.toSorted(), why).toEqual(blocks.toSorted());
        expect(savedState().layout.version, why).toBeGreaterThanOrEqual(told);
        for (const act of work.rail.acts) {
          expect(act.state, why).not.toBe("refused");
          waiting.set(act.id, act);
        }
        // What the person did is saved, on its way, or was changed again since.
        for (const [id, { act, saw }] of waiting) {
          if (work.rail.acts.some((a) => a.id === id)) continue;
          waiting.delete(id);
          if (ops.some((o) => o.id === id) || dismissed.has(id)) continue;
          const { layout } = savedState();
          const names = Object.values(act).flat() as unknown[];
          const other = ops.some(
            (o) =>
              o.by !== by &&
              !Object.values(saw).includes(o.id) &&
              ("reset" in act || "ungroup" in act || o.ids.some((one) => names.includes(one))),
          );
          const rail = fitted(layout.entries, known());
          expect(other || perform(rail, act, known()) === rail, `${why}: lost ${id}`).toBe(true);
          lost++;
        }
      },
    };
    function savedState() {
      return { layout: savedLayout(snapshot, work) };
    }
  }
  let lost = 0;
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
  };
  async function step(name: string, one = pick(devices)!) {
    (steps[name] ?? one.steps[name]!)();
    for (let i = 0; i < 12; i++) await Promise.resolve();
    for (const each of devices) each.check(`seed ${String(seed)}, after ${name}`);
  }
  const usual = ["act", "arrive", "reply", "feed", "list"];
  const rare = ["add", "remove", "lose", "ghost", "retry", "dismiss", "read"];
  for (let i = 0; i < 70; i++) await step(pick([...usual, ...usual, ...usual, ...rare])!);
  for (let i = 0; !devices.every((d) => d.settled()); i++) {
    expect(i, `seed ${String(seed)} never settles`).toBeLessThan(200);
    for (const each of devices)
      for (const name of ["retry", "arrive", "reply", "list", "feed"]) await step(name, each);
  }
  const { layout, blocks } = now();
  for (const each of devices)
    expect(each.shown(), `seed ${String(seed)}`).toEqual(fitted(layout.entries, blocks));
  return { saved: ops.length, lost };
}

test("two devices end up with one rail, and nothing done on either is lost unseen", async () => {
  const total = { saved: 0, lost: 0 };
  for (let seed = 0; seed < 1000; seed++) {
    const end = await play(seed);
    total.saved += end.saved;
    total.lost += end.lost;
  }
  // The sequences are of no use unless both happen often.
  expect(total.saved).toBeGreaterThan(2000);
  expect(total.lost).toBeGreaterThan(200);
});
