import { expect, test } from "vitest";

import { newest, type Point, type Snapshot } from "../src/sync/live";
import { workQueue } from "../src/sync/work-queue";
import {
  WORKSPACE,
  type Block,
  type Change,
  type Details,
  type Editable,
  type Field,
  type Problem,
  type Seen,
} from "../src/sync/types";
import { inForm, inFront, MOST_POINTS, relied, saved, savedName, shown } from "../src/sync/edits";
import { noWork, type Edit, type Work } from "../src/sync/work";

/** The same numbers for the same seed, so a failure can be repeated. */
function random(seed: number) {
  let state = seed + 1;
  const next = () => {
    state = Math.imul(state ^ (state >>> 15), 0x2c1b3c6d) + 0x9e3779b9;
    return ((state ^ (state >>> 13)) >>> 0) / 2 ** 32;
  };
  const below = (n: number) => Math.floor(next() * n);
  return { below, pick: <T>(all: readonly T[]) => all[below(all.length)] };
}
/** Nobody arranges anything here, see `layout.test.ts`. */
const layout = { version: 0, entries: [], off: [], changed: {} };
const workspace = { name: "North", version: 0 };
/** The blocks, and the workspace with its name beside them. */
type State = Record<string, Editable>;
const values: { [F in Field]: Details[F][] } = {
  name: ["One", "Two", "Three"],
  destination: ["https://one.example/", "https://two.example/"],
  glyph: [null, "mail", "chat"],
  paint: ["blue", "red", "green"],
};
const fields = Object.keys(values) as Field[];
/** What a person can change of it. */
const fieldsIn = (id: string) => (id === WORKSPACE ? (["name"] as const) : fields);
const fieldsOf = (set: Partial<Details>) => Object.keys(set) as Field[];
const details = (block: Editable) => fields.map((f) => block[f]);
const looks = (blocks: Editable[]) =>
  Object.fromEntries(blocks.map((b) => [b.block_id, details(b)]));

/** One history of the instance. A restore starts another from an earlier position. */
type History = {
  /** The last position that it shares with the one before. */
  fork: number;
  /** `states[n]` is everything after change n. */
  states: State[];
  /** The fields that a teammate wrote last. */
  mates: Set<string>[];
  marks: string[];
  log: Change[];
  done: Map<string, Change>;
};
const holds = ({ marks }: History, seen: Point[], version = 0) =>
  seen.every((p) => marks[p.position] === p.mark) &&
  Math.max(0, ...seen.map((p) => p.position)) >= version;

type Request = { edit: Edit; answer: (outcome: Change | Problem) => void };
type Outcome = Change | Problem;
/** Something the person typed, until it is saved, replaced or given up. */
type Typed = { id: string; block_id: string; field: Field; value: unknown; since: number };

/**
 * One person with the product's own queue, and their teammates, while answers,
 * changes and lists come in any order, late or never. The person does what the
 * form, the notices and the question before a removal let them do.
 */
async function play(seed: number) {
  const { below, pick } = random(seed);
  const at = (step: string) => `seed ${String(seed)}, after ${step}`;
  const first = (block_id: string): Block => ({
    block_id,
    name: "One",
    destination: "https://one.example/",
    glyph: null,
    personal: false,
    paint: "blue",
    version: 0,
  });
  const unnamed = { block_id: WORKSPACE, name: "One", version: 0 };
  let drawn = 0;
  let instance: History = {
    ...{ fork: 0, states: [{ a: first("a"), b: first("b"), [WORKSPACE]: unnamed }] },
    ...{ mates: [new Set()], marks: ["start"], log: [], done: new Map() },
  };
  const histories = [instance];
  const now = () => instance.states.at(-1)!;
  function save(id: string, operation_id: string, set: Partial<Details> | undefined, mate = false) {
    const { states, mates, marks, log } = instance;
    const position = states.length;
    const { [id]: old, ...others } = now();
    const block: Editable = { ...old!, ...set, version: position };
    const wrote = new Set(mates.at(-1));
    for (const f of fieldsOf(set ?? {}))
      if (old![f] !== block[f]) wrote[mate ? "add" : "delete"](id + f);
    states.push(set ? { ...others, [id]: block } : others);
    mates.push(wrote);
    const mark = `mark${String(drawn++)}`;
    marks.push(mark);
    const effect =
      id === WORKSPACE
        ? { workspace: { name: block.name, version: position } }
        : set
          ? { block }
          : { removed: id };
    const change = { position, mark, operation_id, ...effect } as Change;
    log.push(change);
    return change;
  }
  function act({ id, block_id, set, version, seen, lost }: Edit): Outcome {
    const before = instance.done.get(id);
    if (before) return before;
    if (!holds(instance, seen, version)) return "restored";
    // The page knew of the restore, so what that took back is for the person to decide.
    expect(lost, `seed ${String(seed)}: ${id} is saved again`).toBeFalsy();
    const block = now()[block_id];
    const saw = instance.states[version]?.[block_id];
    if (!block) return "block_unavailable";
    // The instance keeps no earlier names, so it knows only whether this is the last one.
    if (block_id === WORKSPACE && block.version !== version && block.name !== set.name)
      return "name_changed";
    if (!saw || fieldsOf(set).some((f) => block[f] !== saw[f] && block[f] !== set[f]))
      return "block_changed";
    const change = save(block_id, id, set);
    instance.done.set(id, change);
    return change;
  }

  // The page.
  const isBlock = (one: Editable): one is Block => one.block_id !== WORKSPACE;
  let work: Work = noWork;
  const listed = ({ states, marks }: History, position: number, seen?: Point[]): Snapshot => ({
    ...{ position, mark: marks[position]!, restored: !!seen && !holds(instance, seen) },
    ...{ blocks: Object.values(states[position]!).filter(isBlock), layout },
    workspace: {
      name: states[position]![WORKSPACE]!.name,
      version: states[position]![WORKSPACE]!.version,
    },
  });
  let snapshot = listed(instance, 0);
  let requests: (Request & { outcome?: Outcome; from?: History })[] = [];
  /** Given up by the page. The instance may still get to them. */
  let ghosts: Edit[] = [];
  let reading: { waiting: (() => void)[]; look: () => void; arrive: () => void } | undefined;
  /** The newest change to each block that this page was told, apart from the feed. */
  let told: Record<string, Point> = {};
  /**
   * The history that the page is in. There is none between two answers from different
   * ones, until the page asks again and finds out.
   */
  const inside = () => {
    const { position, mark } = snapshot;
    const points = [{ position, mark }, ...Object.values(told), ...work.seen];
    return histories.findLast((h) => holds(h, points));
  };
  /** A new read takes the place of one on its way, for whoever waits for that too. */
  function read() {
    const { seen, answered } = queue.asking();
    expect(seen.length).toBeLessThanOrEqual(50);
    let from = instance;
    const known = told;
    const waiting = reading?.waiting ?? [];
    const next = { answer: undefined as unknown as Snapshot, waiting, look, arrive };
    function look() {
      from = instance;
      next.answer = listed(instance, instance.states.length - 1, seen);
    }
    function arrive() {
      reading = undefined;
      const { restored } = next.answer;
      snapshot = newest(snapshot, next.answer) as Snapshot;
      cover(from, next.answer.position);
      if (restored) forgive();
      // What it heard before it asked is in this list, or it is no longer so.
      else
        told = Object.fromEntries(
          Object.entries(told).filter(([id, p]) => known[id] !== p || holds(from, [p])),
        );
      answered(next.answer);
      queue.look();
      for (const go of waiting) go();
    }
    look();
    reading = next;
    return new Promise<void>((resolve) => waiting.push(resolve));
  }
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send: (edit) =>
      new Promise((resolve) => {
        const before = work.history;
        const request: Request & { from?: History } = {
          edit,
          answer(outcome) {
            requests = requests.filter((r) => r !== request);
            // Otherwise the page asks the same again.
            if (work.history === before) hear(outcome, edit, request.from);
            resolve(outcome);
          },
        };
        requests.push(request);
      }),
    arrange: () => Promise.reject(new Error("nobody arranges anything here")),
    reread: read,
  });
  /** Edits that a list or the feed told this page of, apart from the reply to them. */
  const proved = new Set<string>();
  function cover({ done }: History, position: number) {
    for (const [id, change] of done) if (change.position <= position) proved.add(id);
  }
  /**
   * The instance went back, and the page with it. What it was told is no longer so. Only
   * the reply to an edit is no reason to forget what the person typed.
   */
  function forgive() {
    told = {};
    const kept = new Set(work.edits.flatMap((e) => [e.id, ...(e.joined ?? [])]));
    typed = typed.filter((t) => kept.has(t.id) || !proved.has(t.id));
  }
  function hear(answer: Outcome, edit?: Edit, from = instance) {
    // Nobody waits for the answer to an edit that was given up.
    if (answer === "block_unavailable" && !work.edits.some((e) => e.id === edit?.id)) return;
    const outcome =
      answer === "block_unavailable"
        ? from.log.findLast((c) => "removed" in c && c.removed === edit?.block_id)
        : answer;
    if (!outcome || typeof outcome === "string") return;
    if ("layout" in outcome) return;
    const id =
      "workspace" in outcome
        ? WORKSPACE
        : "block" in outcome
          ? outcome.block.block_id
          : outcome.removed;
    const { position, mark } = outcome;
    const old = told[id];
    // Lower is only older within one history.
    const older =
      old && position <= old.position && histories.some((h) => holds(h, [old, outcome]));
    if (!older) told = { ...told, [id]: { position, mark } };
  }
  const list = (): Editable[] => [...saved(snapshot, work), savedName(snapshot, work)];
  const open = (id: string) => work.edits.some((e) => e.block_id === id && e.state !== "refused");

  // The person.
  let typed: Typed[] = [];
  /** The edit the open form sent. */
  let form: { id: string; block_id: string } | undefined;
  /** All that each edit was about, also what a later one replaced. */
  const about = new Map<string, Field[]>();
  let restored = false;
  /**
   * Edits of their own that the page stopped asking about, because the person gave up or a
   * teammate saved the very same. They may still arrive. Those made on top of one know
   * that, and for any that the person makes from here on it is news like any other.
   */
  const left: { id: string; block_id: string; known: string[] }[] = [];
  /** Those the page asks about, with their block. */
  let asked = new Map<string, string>();
  /** Whether it was saved, where the page is. Nobody can tell between two histories. */
  const was = ({ block_id, field, value, since }: Typed) => {
    const here = inside();
    if (!here) return true;
    const after = Math.min(since, here === histories[0] ? since : here.fork + 1);
    return here.states.slice(after).some((s) => s[block_id]?.[field] === value);
  };
  const forget = (edit: Edit) =>
    (typed = typed.filter(
      ({ block_id, field, value }) => block_id !== edit.block_id || edit.set[field] !== value,
    ));
  function close() {
    const edit = inForm(work.edits, form?.id);
    form = undefined;
    // Only what the form showed as refused is given up with it.
    if (edit?.state !== "refused") return;
    forget(edit);
    queue.discard(edit.id);
  }
  const steps: Record<string, () => void> = {
    teammate() {
      const id = pick(["a", "b", WORKSPACE])!;
      if (!now()[id]) return;
      const field = pick(fieldsIn(id))!;
      const set = below(25) || id === WORKSPACE ? { [field]: pick(values[field]) } : undefined;
      save(id, `t${String(drawn)}`, set, true);
    },
    edit() {
      if (form) close();
      const before = shown(list(), work.edits)[below(3)];
      if (!before) return;
      const { block_id } = before;
      // The form opens with what needs a decision.
      const found = work.edits.find(
        (e) => e.block_id === block_id && (e.state === "refused" || e.state === "unknown"),
      );
      if (found?.state === "unknown") return below(2) ? queue.retry(found.id) : undefined;
      const set: Partial<Details> = {};
      const saw: Seen = {};
      for (const f of fieldsIn(block_id)) {
        const mine = found && f in found.set;
        // A field with news is decided about: their own value, or the saved one.
        if (mine ? !below(3) : below(2)) continue;
        const value = mine && below(2) ? found.set[f] : pick(values[f]);
        if (value === before[f]) continue;
        Object.assign(set, { [f]: value });
        Object.assign(saw, { [f]: [before[f]] });
      }
      if (found) forget(found);
      if (!fieldsOf(set).length) return found && queue.discard(found.id);
      const id = queue.edit(before, set, saw, found?.id);
      typed = typed.filter((t) => t.block_id !== block_id || !(t.field in set));
      for (const field of fieldsOf(set))
        typed.push({ id, block_id, field, value: set[field], since: before.version + 1 });
      about.set(id, fieldsOf(set));
      form = { id, block_id };
    },
    close,
    /** Again, or no longer asking, from the notice or the form. */
    decide() {
      const edit = pick(work.edits);
      if (!edit) return;
      const front = inFront(work.edits, edit);
      if (front.state === "unknown" && below(3)) return queue.retry(front.id);
      if (edit.state !== "unknown" && edit.state !== "refused") return;
      if (edit === inForm(work.edits, form?.id)) return;
      forget(edit);
      queue.discard(edit.id);
    },
    arrive() {
      const request = pick(requests.filter((r) => !r.outcome));
      if (!request) return;
      request.outcome = below(20) ? act(request.edit) : "forbidden";
      request.from = instance;
    },
    reply() {
      const request = pick(requests.filter((r) => r.outcome));
      request?.answer(request.outcome!);
    },
    lose() {
      const request = pick(requests);
      if (!request) return;
      if (!request.outcome) ghosts.push(request.edit);
      request.answer("unknown");
    },
    ghost() {
      const edit = ghosts.shift();
      if (edit) act(edit);
    },
    remove() {
      const id = pick(["a", "b"])!;
      // Their own edits are settled first.
      if (form || below(4) || open(id) || !list().some((b) => b.block_id === id)) return;
      if (!now()[id] || !holds(instance, work.seen)) return;
      const change = save(id, `r${String(drawn)}`, undefined);
      hear(change);
      queue.heard(change, [], "added");
      queue.removed(id);
      typed = typed.filter((t) => t.block_id !== id);
    },
    duplicate() {
      const here = inside();
      const change = pick(here?.log.slice(0, snapshot.position) ?? []);
      if (!change) return;
      hear(change, undefined, here);
      queue.heard(change);
    },
    /** The page asks for what comes next, and hears the answer now or later. */
    feed() {
      if (!following) {
        const { seen, answered } = queue.asking();
        const from = instance;
        const change = holds(from, seen) ? from.log[snapshot.position] : "refused";
        const before = work.history;
        following = () => {
          if (work.history !== before) return;
          if (change === "refused") return void read();
          if (!change) return;
          answered(change);
          if (change.position !== snapshot.position + 1) return;
          snapshot = listed(from, change.position);
          cover(from, change.position);
          queue.applied(change);
          queue.look();
        };
        if (!below(3)) return;
      }
      const hear = following;
      following = undefined;
      hear();
    },
    read: () => void read(),
    list: () => reading?.arrive(),
    /**
     * The instance restarts from a backup and has forgotten what came after it. Others
     * then change things past the position that this page is at. Nobody tells the page.
     */
    restore() {
      const { states, mates, marks, log, done } = instance;
      const position = states.length - 2 - below(4);
      if (position < 0 || below(2)) return;
      restored = true;
      instance = {
        fork: position,
        ...{ states: states.slice(0, position + 1), mates: mates.slice(0, position + 1) },
        ...{ marks: marks.slice(0, position + 1), log: log.slice(0, position) },
        done: new Map([...done].filter(([, change]) => change.position <= position)),
      };
      histories.push(instance);
      for (let i = below(8); i; i--) steps["teammate"]!();
      if (states.length <= instance.states.length) overtaken++;
    },
  };
  let following: (() => void) | undefined;
  let overtaken = 0;

  const refused = new Map<string, string>();
  function check(step: string) {
    const why = at(step);
    // Nothing that this page was told is ever forgotten.
    const expected: Record<string, unknown> = {};
    const here = inside();
    for (const id of ["a", "b", WORKSPACE]) {
      const block = here?.states[Math.max(snapshot.position, told[id]?.position ?? 0)]![id];
      if (!block) continue;
      const seen: Partial<Details> = { ...block };
      for (const { block_id, state, set, saw } of work.edits) {
        if (block_id !== id || state === "refused") continue;
        const fit = (f: Field) =>
          seen[f] === set[f] || (saw[f] as readonly unknown[]).includes(seen[f]);
        if (fieldsOf(set).every(fit)) Object.assign(seen, set);
      }
      expected[id] = fields.map((f) => seen[f]);
    }
    if (here) expect(looks(shown(list(), work.edits)), why).toEqual(expected);

    const ids = work.edits.map((e) => e.id);
    for (const [id, block_id] of asked) {
      const { position = Infinity } = instance.done.get(id) ?? {};
      const isHeard = position <= Math.max(snapshot.position, told[block_id]?.position ?? 0);
      if (!ids.includes(id) && !isHeard) left.push({ id, block_id, known: ids });
    }
    asked = new Map(
      work.edits.flatMap((e) => (e.state === "refused" ? [] : [[e.id, e.block_id] as const])),
    );
    for (const edit of work.edits) {
      const front = inFront(work.edits, edit);
      // On its way, behind one that is, or in front of the person.
      const isBehind = work.edits.some(
        (e) => e.block_id === edit.block_id && e.state === "sending" && e !== front,
      );
      if (!isBehind) expect(["sending", "unknown", "refused"], why).toContain(front.state);
      // Never two at once.
      const same = work.edits.filter((e) => e.block_id === edit.block_id && e.state === "sending");
      expect(same.length, why).toBeLessThan(2);
      if (front.state === "sending")
        expect(requests.some((r) => r.edit.id === front.id) || !!reading, why).toBe(true);
      // What is saved in one history says nothing about an edit from another.
      const block =
        here &&
        front.state === "unknown" &&
        !front.lost &&
        list().find((b) => b.block_id === front.block_id);
      if (block) expect(block.version, why).toBeGreaterThanOrEqual(front.version);
      // An edit is refused for a change that someone else made, or that a restore did.
      const as = `${edit.id} ${JSON.stringify(edit.set)}`;
      if (
        (edit.problem === "block_changed" || edit.problem === "name_changed") &&
        refused.get(edit.id) !== as &&
        !restored &&
        !left.some(
          ({ id, block_id, known }) =>
            block_id === edit.block_id && instance.done.has(id) && !known.includes(edit.id),
        )
      )
        expect(
          [edit.id, ...(edit.joined ?? [])]
            .flatMap((id) => about.get(id)!)
            .some((f) =>
              // Where the page is, or anywhere since.
              here!.mates.slice(snapshot.position).some((m) => m.has(edit.block_id + f)),
            ),
          `${why}: nobody else changed what ${as} is about`,
        ).toBe(true);
      if (edit.state === "refused") refused.set(edit.id, as);
    }
    // One place for each block, so that nobody has to look for the rest.
    const places = work.edits.filter((e) => e.state === "refused").map((e) => e.block_id);
    expect(new Set(places).size, why).toBe(places.length);

    // A restored instance may be back where it is so already.
    if (restored)
      typed = typed.filter(
        ({ block_id, field, value }) =>
          work.edits.some((e) => e.block_id === block_id && e.set[field] === value) ||
          list().find((b) => b.block_id === block_id)?.[field] !== value,
      );
    // What the person typed is saved, or still here.
    for (const one of typed)
      expect(
        was(one) ||
          work.edits.some((e) => e.block_id === one.block_id && e.set[one.field] === one.value),
        `${why}: ${one.id} lost its ${one.field} "${String(one.value)}"`,
      ).toBe(true);
    // A form closes by itself only when nothing it sent is still undecided.
    if (form && !inForm(work.edits, form.id)) {
      const { id } = form;
      for (const one of typed.filter((t) => t.id === id)) expect(was(one), why).toBe(true);
      form = undefined;
    }
  }
  const answered = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
  };
  async function step(name: string) {
    steps[name]!();
    await answered();
    check(name);
  }
  const usual = ["teammate", "edit", "arrive", "reply", "feed", "list", "decide"];
  const rare = ["lose", "ghost", "close", "duplicate", "read", "remove", "restore"];
  for (let i = 0; i < 70; i++) await step(pick([...usual, ...usual, ...rare])!);
  // Everything arrives in the end, and the person asks until it does.
  const behind = () => inside() !== instance || !!instance.log[snapshot.position];
  for (let i = 0; work.edits.some((e) => e.state !== "refused") || behind(); i++) {
    expect(i, `seed ${String(seed)} never settles`).toBeLessThan(300);
    for (const { id, state } of work.edits) if (state === "unknown") queue.retry(id);
    for (const name of ["arrive", "reply", "list", "feed"]) await step(name);
  }
  expect(looks(shown(list(), work.edits)), at("the end")).toEqual(looks(Object.values(now())));
  return { accepted: instance.done.size, refused: work.edits.length, overtaken };
}

/** Others once in a while, as `VITE_SEEDS=1500-50000`. */
const [from, to] = ((import.meta.env.VITE_SEEDS as string | undefined) ?? "0-1500")
  .split("-")
  .map(Number) as [number, number];
test("an edit is always saved, on its way or up to the person who made it", async () => {
  let accepted = 0;
  let refused = 0;
  let overtaken = 0;
  for (let seed = from; seed < to; seed++) {
    const end = await play(seed);
    accepted += end.accepted;
    refused += end.refused;
    overtaken += end.overtaken;
  }
  // The sequences are of no use unless both happen often.
  expect(accepted).toBeGreaterThan(1500);
  expect(refused).toBeGreaterThan(300);
  expect(overtaken).toBeGreaterThan(300);
}, 600_000);

test("what was unfinished when the instance was restored is up to the person", async () => {
  const block = (block_id: string, name: string, version: number): Block => ({
    ...{ block_id, name, version },
    ...{ destination: "https://one.example/", glyph: null, personal: false, paint: "blue" },
  });
  const [a, b] = [block("a", "One", 1), block("b", "One", 2)];
  let snapshot: Snapshot = {
    ...{ position: 2, mark: "2", restored: false },
    ...{ blocks: [a, b], layout, workspace },
  };
  let work = noWork;
  const sent: Edit[] = [];
  let outcome: Problem = "unknown";
  let reply: ((change: Change) => void) | undefined;
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    send(edit) {
      sent.push(edit);
      if (edit.block_id === "a" || reply) return Promise.resolve(outcome);
      return new Promise((resolve) => (reply = resolve));
    },
    arrange: () => Promise.reject(new Error("nobody arranges anything here")),
    // Read again, the list says the same.
    reread: () => Promise.resolve(queue.asking().answered({ ...snapshot, restored: false })),
  });
  const states = (id: string) =>
    work.edits.flatMap((e) => (e.block_id === id ? [[e.state, e.problem, e.set]] : []));
  queue.edit(a, { name: "Two" }, { name: ["One"] });
  // The answer to the first of these takes long. The second waits for it.
  const slow = queue.edit(b, { name: "Two" }, { name: ["One"] });
  queue.edit({ ...b, name: "Two" }, { paint: "red" }, { paint: ["blue"] });
  await expect.poll(() => states("a")[0]![0]).toBe("unknown");

  // In the other history somebody else gave the first block the same name.
  const { answered } = queue.asking();
  const theirs = block("a", "Two", 5);
  snapshot = { ...snapshot, position: 5, mark: "other 5", restored: true, blocks: [theirs, b] };
  answered(snapshot);
  queue.look();
  await expect.poll(() => states("a")[0]![0]).toBe("unknown");
  queue.look();
  // That does not make it this person's. The instance has to say what became of theirs.
  expect(states("a")).toEqual([["unknown", undefined, { name: "Two" }]]);
  outcome = "restored";
  queue.retry(work.edits.find((e) => e.block_id === "a")!.id);
  // Theirs is not there. The block has that name all the same, so nothing is left to offer.
  await expect.poll(() => states("a")).toEqual([]);

  // An answer from the lost history says nothing about this one, so it is asked again.
  // What the person did after it is kept with it, and neither is sent as if it were new.
  reply!({ position: 3, mark: "3", operation_id: slow, block: { ...b, name: "Two", version: 3 } });
  await expect
    .poll(() => states("b"))
    .toEqual([["refused", "restored", { name: "Two", paint: "red" }]]);
  expect(sent.filter((e) => e.block_id === "b").map((e) => e.id)).toEqual([slow, slow]);
  expect(saved(snapshot, work)).toEqual([theirs, b]);
});

test("a refusal because of a restore is judged by the list from after it", async () => {
  const block = (name: string, version: number): Block => ({
    ...{ block_id: "a", name, version },
    ...{ destination: "https://one.example/", glyph: null, personal: false, paint: "blue" },
  });
  const list = (position: number, name: string, restored = false): Snapshot => ({
    ...{ position, mark: `${name} ${String(position)}`, restored, layout, workspace },
    blocks: [block(name, position)],
  });
  let snapshot = list(2, "One");
  let work = noWork;
  const queue = workQueue({
    work: () => work,
    update: (change) => void (work = change(work)),
    snapshot: () => snapshot,
    // The instance went back, and the page hears it from this answer first.
    send: () => Promise.resolve("restored"),
    arrange: () => Promise.reject(new Error("nobody arranges anything here")),
    reread() {
      const { answered } = queue.asking();
      snapshot = list(5, "Two", true);
      answered(snapshot);
      return Promise.resolve();
    },
  });
  queue.edit(block("One", 2), { name: "Two" }, { name: ["One"] });
  // It has that name there, so there is nothing left to decide.
  await expect.poll(() => [snapshot.position, work.edits]).toEqual([5, []]);
});

test("a request names no more points than an instance looks up, and the last ones", () => {
  const seen = Array.from({ length: MOST_POINTS + 10 }, (_, i) => ({
    position: i,
    mark: `m${String(i)}`,
  }));
  const named = relied({ seen }).map((p) => p.position);
  expect(named).toHaveLength(MOST_POINTS);
  expect(Math.min(...named)).toBe(10);
  // `checkHistories` finds that the instance takes this many, and not one more.
  expect(MOST_POINTS).toBe(50);
});
