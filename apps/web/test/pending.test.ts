import { expect, test } from "vitest";

import {
  confirm,
  enqueue,
  noWork,
  proven,
  refuse,
  saved,
  shown,
  type Block,
  type Change,
  type Details,
  type Edit,
  type Field,
  type Work,
} from "../src/components/station/pending";

/** The same numbers for the same seed, so a failure can be repeated. */
function random(seed: number) {
  let state = seed + 1;
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(all: readonly T[]) => all[below(all.length)]! };
}
type State = Record<string, Block>;
const values: { [F in Field]: Details[F][] } = {
  name: ["One", "Two", "Three"],
  destination: ["https://one.example/", "https://two.example/"],
  glyph: [null, "mail", "chat"],
  paint: ["blue", "red", "green"],
};
const fields = Object.keys(values) as Field[];
const details = (block: Block) => fields.map((f) => block[f]);

/** One person and their teammates, with answers and changes in any order. */
function play(seed: number) {
  const { below, pick } = random(seed);
  const first = (block_id: string): Block => ({
    block_id,
    name: "One",
    destination: "https://one.example/",
    glyph: null,
    paint: "blue",
    version: 0,
  });
  // The instance. `states[n]` is everything after change n.
  const states: State[] = [{ a: first("a"), b: first("b") }];
  const log: Change[] = [];
  const outcomes = new Map<string, Change | "block_changed" | "block_unavailable">();
  const now = () => states.at(-1)!;
  function save(id: string, operation_id: string, set: Partial<Details> | undefined) {
    const position = states.length;
    const { [id]: old, ...others } = now();
    const block = { ...old!, ...set, version: position };
    states.push(set ? { ...others, [id]: block } : others);
    const change = {
      position,
      operation_id,
      ...(set ? { block } : { removed: id }),
    } as Change;
    log.push(change);
    return change;
  }
  function act({ id, block_id, set, version }: Edit) {
    if (outcomes.has(id)) return;
    const block = now()[block_id];
    const seen = states[version]![block_id]!;
    const overwrites = (Object.keys(set) as Field[]).some(
      (f) => block && block[f] !== seen[f] && block[f] !== set[f],
    );
    outcomes.set(
      id,
      !block ? "block_unavailable" : overwrites ? "block_changed" : save(block_id, id, set),
    );
  }

  // The page.
  let work: Work = noWork;
  let position = 0;
  /** What this page was told apart from the feed: the newest change to each block. */
  const told: Record<string, number> = { a: 0, b: 0 };
  let count = 0;
  const list = () => saved({ position, blocks: Object.values(states[position]!) }, work);
  const patch = (id: string, more: Partial<Edit>) => {
    work = { ...work, edits: work.edits.map((e) => (e.id === id ? { ...e, ...more } : e)) };
  };
  const inState = (...wanted: Edit["state"][]) =>
    work.edits.filter((e) => wanted.includes(e.state));
  function hear(change: Change) {
    const id = "block" in change ? change.block.block_id : change.removed;
    told[id] = Math.max(told[id]!, change.position);
    work = confirm(work, change, position);
  }
  /** Whatever the person typed and nobody saved stays, also when more of it is refused. */
  function fail(edit: Edit, problem: "block_changed" | "block_unavailable") {
    const kept = () => inState("refused").find((e) => e.block_id === edit.block_id)?.set;
    const wanted = { ...kept(), ...edit.set };
    work = refuse(work, edit.id, problem);
    expect(kept(), `seed ${String(seed)}`).toEqual(wanted);
  }
  function settle() {
    const known = list();
    work = { ...work, edits: work.edits.filter((e) => !proven(e, known)) };
  }
  const steps: Record<string, () => void> = {
    teammate() {
      const id = pick(["a", "b"]);
      if (!now()[id]) return;
      const field = pick(fields);
      save(
        id,
        `t${String(states.length)}`,
        below(25) ? { [field]: pick(values[field]) } : undefined,
      );
    },
    edit() {
      const block = shown(list(), work.edits)[below(2)];
      if (!block) return;
      const chosen = fields.filter(() => !below(2));
      const set: Partial<Details> = {};
      const saw: Partial<Details> = {};
      for (const f of chosen) {
        Object.assign(set, { [f]: pick(values[f]) });
        Object.assign(saw, { [f]: block[f] });
      }
      if (!chosen.length) return;
      const { block_id, version } = block;
      const id = `e${String(count++)}`;
      const edit: Edit = { id, block_id, before: block, set, saw, version, state: "waiting" };
      work = enqueue(work, edit, undefined);
    },
    send() {
      const edit = inState("waiting").find(
        (e) =>
          inState("waiting", "sending", "unknown").find((o) => o.block_id === e.block_id) === e,
      );
      if (!edit) return;
      const block = list().find((b) => b.block_id === edit.block_id);
      const news =
        block &&
        (Object.keys(edit.set) as Field[]).some(
          (f) => block[f] !== edit.saw[f] && block[f] !== edit.set[f],
        );
      if (!block || news) fail(edit, block ? "block_changed" : "block_unavailable");
      else patch(edit.id, { state: "sending", version: block.version });
    },
    arrive() {
      const edit = pick(inState("sending"));
      if (edit) act(edit);
    },
    reply() {
      const edit = pick(inState("sending").filter((e) => outcomes.has(e.id)));
      if (!edit) return;
      const outcome = outcomes.get(edit.id)!;
      if (typeof outcome === "string") fail(edit, outcome);
      else hear(outcome);
    },
    lose() {
      const edit = pick(inState("sending"));
      if (edit) patch(edit.id, { state: "unknown" });
    },
    again() {
      const edit = pick(inState("unknown"));
      if (edit) patch(edit.id, { state: "sending" });
    },
    remove() {
      const id = pick(["a", "b"]);
      // The answer is ahead of the feed, and an edit may still be unknown.
      if (now()[id] && !below(4) && !inState("waiting", "sending").some((e) => e.block_id === id))
        hear(save(id, `r${String(states.length)}`, undefined));
    },
    duplicate() {
      const change = pick(log.filter((c) => c.position <= position));
      if (change) hear(change);
    },
    feed() {
      const change = log[position];
      if (!change) return;
      position++;
      hear(change);
      settle();
    },
    jump() {
      position = states.length - 1;
      settle();
    },
  };

  function check(step: string) {
    const why = `seed ${String(seed)}, after ${step}`;
    const expected: Record<string, unknown> = {};
    for (const id of ["a", "b"]) {
      // Nothing that this page was told is ever forgotten.
      const block = states[Math.max(position, told[id]!)]![id];
      if (!block) continue;
      const seen: Details = { ...block };
      for (const { block_id, state, set, saw } of work.edits) {
        if (block_id !== id || state === "refused") continue;
        const own = Object.keys(set) as Field[];
        if (own.every((f) => [saw[f], set[f]].includes(seen[f]))) Object.assign(seen, set);
      }
      expected[id] = fields.map((f) => seen[f]);
    }
    const actual = Object.fromEntries(
      shown(list(), work.edits).map((b) => [b.block_id, details(b)]),
    );
    expect(actual, why).toEqual(expected);
  }
  const usual = ["teammate", "edit", "send", "arrive", "reply", "feed"];
  const names = [...usual, ...usual, "lose", "again", "duplicate", "jump", "remove"];
  for (let i = 0; i < 60; i++) {
    const name = pick(names);
    steps[name]!();
    check(name);
  }
  // Everything arrives in the end.
  for (let i = 0; inState("waiting", "sending", "unknown").length || log[position]; i++) {
    expect(i, `seed ${String(seed)} never settles`).toBeLessThan(300);
    for (const name of ["send", "again", "arrive", "reply", "feed"]) steps[name]!();
    check("the end");
  }
  const final = (blocks: Block[]) =>
    Object.fromEntries(blocks.map((b) => [b.block_id, details(b)]));
  expect(final(shown(list(), work.edits))).toEqual(final(Object.values(now())));
  // An edit is either saved or still here with what the person typed.
  const kept = new Set(work.edits.flatMap((e) => Object.keys(e.set).map((f) => e.block_id + f)));
  return { saved: [...outcomes.values()].filter((o) => typeof o !== "string").length, kept };
}

test("every view shows what is saved with the edits that can still be saved", () => {
  let accepted = 0;
  let refused = 0;
  for (let seed = 0; seed < 1500; seed++) {
    const end = play(seed);
    accepted += end.saved;
    refused += end.kept.size;
  }
  // The sequences are of no use unless both happen often.
  expect(accepted).toBeGreaterThan(1500);
  expect(refused).toBeGreaterThan(300);
});
