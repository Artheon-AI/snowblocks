import { expect, test } from "vitest";

import { newest, type Snapshot } from "../src/components/station/live";
import {
  inForm,
  inFront,
  noWork,
  saved,
  shown,
  type Block,
  type Change,
  type Details,
  type Edit,
  type Field,
  type Problem,
  type Seen,
  type Work,
  workQueue,
} from "../src/components/station/pending";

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
const layout = { version: 0, entries: [], changed: {} };
type State = Record<string, Block>;
const values: { [F in Field]: Details[F][] } = {
  name: ["One", "Two", "Three"],
  destination: ["https://one.example/", "https://two.example/"],
  glyph: [null, "mail", "chat"],
  paint: ["blue", "red", "green"],
};
const fields = Object.keys(values) as Field[];
const fieldsOf = (set: Partial<Details>) => Object.keys(set) as Field[];
const details = (block: Block) => fields.map((f) => block[f]);
const looks = (blocks: Block[]) => Object.fromEntries(blocks.map((b) => [b.block_id, details(b)]));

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
    paint: "blue",
    version: 0,
  });
  // The instance. `states[n]` is everything after change n, and `mates[n]` the
  // fields that a teammate wrote last.
  const states: State[] = [{ a: first("a"), b: first("b") }];
  const mates: Set<string>[] = [new Set()];
  const log: Change[] = [];
  const done = new Map<string, Change>();
  const now = () => states.at(-1)!;
  function save(id: string, operation_id: string, set: Partial<Details> | undefined, mate = false) {
    const position = states.length;
    const { [id]: old, ...others } = now();
    const block = { ...old!, ...set, version: position };
    const wrote = new Set(mates.at(-1));
    for (const f of fieldsOf(set ?? {}))
      if (old![f] !== block[f]) wrote[mate ? "add" : "delete"](id + f);
    states.push(set ? { ...others, [id]: block } : others);
    mates.push(wrote);
    const effect = set ? { block } : { removed: id };
    const change = { position, operation_id, ...effect } as Change;
    log.push(change);
    return change;
  }
  function act({ id, block_id, set, version }: Edit): Outcome {
    const before = done.get(id);
    if (before) return before;
    const block = now()[block_id];
    const seen = states[version]?.[block_id];
    if (!block) return "block_unavailable";
    if (!seen || fieldsOf(set).some((f) => block[f] !== seen[f] && block[f] !== set[f]))
      return "block_changed";
    const change = save(block_id, id, set);
    done.set(id, change);
    return change;
  }

  // The page.
  let work: Work = noWork;
  let snapshot: Snapshot = { position: 0, blocks: Object.values(states[0]!), layout };
  let requests: (Request & { outcome?: Outcome })[] = [];
  /** Given up by the page. The instance may still get to them. */
  let ghosts: Edit[] = [];
  let reading: { waiting: (() => void)[]; look: () => void; arrive: () => void } | undefined;
  /** The newest change to each block that this page was told, apart from the feed. */
  let told: Record<string, number> = {};
  /** A new read takes the place of one on its way, for whoever waits for that too. */
  function read() {
    const asked = snapshot.position;
    const arrived = queue.asking();
    const waiting = reading?.waiting ?? [];
    const next = { answer: undefined as unknown as Snapshot, waiting, look, arrive };
    function look() {
      next.answer = { position: states.length - 1, blocks: Object.values(now()), layout, asked };
    }
    function arrive() {
      reading = undefined;
      arrived(next.answer);
      snapshot = newest(snapshot, next.answer) as Snapshot;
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
        const request: Request = {
          edit,
          answer(outcome) {
            requests = requests.filter((r) => r !== request);
            hear(outcome, edit);
            resolve(outcome);
          },
        };
        requests.push(request);
      }),
    arrange: () => Promise.reject(new Error("nobody arranges anything here")),
    reread: read,
  });
  function hear(answer: Outcome, edit?: Edit) {
    const outcome =
      answer === "block_unavailable"
        ? log.findLast((c) => "removed" in c && c.removed === edit?.block_id)
        : answer;
    if (!outcome || typeof outcome === "string") return;
    if ("layout" in outcome) return;
    const id = "block" in outcome ? outcome.block.block_id : outcome.removed;
    told[id] = Math.max(told[id] ?? 0, outcome.position);
  }
  const list = () => saved(snapshot, work);
  const open = (id: string) => work.edits.some((e) => e.block_id === id && e.state !== "refused");

  // The person.
  let typed: Typed[] = [];
  /** The edit the open form sent. */
  let form: { id: string; block_id: string } | undefined;
  /** All that each edit was about, also what a later one replaced. */
  const about = new Map<string, Field[]>();
  let restored = false;
  /** Blocks with an edit of their own that no waiting edit knows of any more. */
  const unsure = new Set<string>();
  const was = ({ block_id, field, value, since }: Typed) =>
    states.slice(since).some((s) => s[block_id]?.[field] === value);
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
      const id = pick(["a", "b"])!;
      if (!now()[id]) return;
      const field = pick(fields)!;
      const set = below(25) ? { [field]: pick(values[field]) } : undefined;
      save(id, `t${String(states.length)}`, set, true);
    },
    edit() {
      if (form) close();
      const before = shown(list(), work.edits)[below(2)];
      if (!before) return;
      const { block_id } = before;
      // The form opens with what needs a decision.
      const found = work.edits.find(
        (e) => e.block_id === block_id && (e.state === "refused" || e.state === "unknown"),
      );
      if (found?.state === "unknown") return below(2) ? queue.retry(found.id) : undefined;
      const set: Partial<Details> = {};
      const saw: Seen = {};
      for (const f of fields) {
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
      // Edits made on top of it know that it may still arrive. For any that the
      // person makes from here on, it is news like any other.
      const later = work.edits.flatMap((e) =>
        e.block_id === edit.block_id && e.state === "waiting" ? fieldsOf(e.set) : [],
      );
      if (!fieldsOf(edit.set).every((f) => later.includes(f))) unsure.add(edit.block_id);
      queue.discard(edit.id);
    },
    arrive() {
      const request = pick(requests.filter((r) => !r.outcome));
      if (request) request.outcome = below(20) ? act(request.edit) : "forbidden";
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
      if (!now()[id]) return;
      const change = save(id, `r${String(states.length)}`, undefined);
      hear(change);
      queue.heard(change);
      queue.removed(id);
      typed = typed.filter((t) => t.block_id !== id);
    },
    duplicate() {
      const change = pick(log.slice(0, snapshot.position));
      if (!change) return;
      hear(change);
      queue.heard(change);
    },
    feed() {
      const change = log[snapshot.position];
      if (!change) return;
      snapshot = {
        position: change.position,
        blocks: Object.values(states[change.position]!),
        layout,
      };
      queue.heard(change);
      queue.look();
    },
    read: () => void read(),
    list: () => reading?.arrive(),
    /** The instance restarts from a backup and has forgotten what came after it. */
    restore() {
      const back = 1 + below(3);
      const position = snapshot.position - back;
      if (position < 0 || below(3)) return;
      restored = true;
      // What was saved by then is not the page's to keep.
      const kept = new Set(work.edits.flatMap((e) => [e.id, ...(e.joined ?? [])]));
      typed = typed.filter((t) => kept.has(t.id) && !was(t));
      states.length = mates.length = position + 1;
      log.length = position;
      for (const [id, change] of done) if (change.position > position) done.delete(id);
      typed.forEach((t) => (t.since = Math.min(t.since, position)));
      ghosts = [];
      for (const { answer } of requests) answer("unknown");
      reading?.look();
      told = {};
    },
  };

  const refused = new Map<string, string>();
  function check(step: string) {
    const why = at(step);
    // Nothing that this page was told is ever forgotten.
    const expected: Record<string, unknown> = {};
    for (const id of ["a", "b"]) {
      const block = states[Math.max(snapshot.position, told[id] ?? 0)]![id];
      if (!block) continue;
      const seen: Details = { ...block };
      for (const { block_id, state, set, saw } of work.edits) {
        if (block_id !== id || state === "refused") continue;
        const fit = (f: Field) =>
          seen[f] === set[f] || (saw[f] as readonly unknown[]).includes(seen[f]);
        if (fieldsOf(set).every(fit)) Object.assign(seen, set);
      }
      expected[id] = fields.map((f) => seen[f]);
    }
    expect(looks(shown(list(), work.edits)), why).toEqual(expected);

    for (const edit of work.edits) {
      const front = inFront(work.edits, edit);
      // On its way, behind one that is, or in front of the person.
      expect(["sending", "unknown", "refused"], why).toContain(front.state);
      if (front.state === "sending")
        expect(requests.some((r) => r.edit.id === front.id) || !!reading, why).toBe(true);
      // One that a restored instance never had is sent again without asking.
      const block = front.state === "unknown" && list().find((b) => b.block_id === front.block_id);
      if (block) expect(block.version, why).toBeGreaterThanOrEqual(front.version);
      // An edit is refused for a change that someone else made, or that a restore did.
      const as = `${edit.id} ${JSON.stringify(edit.set)}`;
      if (
        edit.problem === "block_changed" &&
        refused.get(edit.id) !== as &&
        !restored &&
        !unsure.has(edit.block_id)
      )
        expect(
          [edit.id, ...(edit.joined ?? [])]
            .flatMap((id) => about.get(id)!)
            .some((f) => mates.at(-1)!.has(edit.block_id + f)),
          `${why}: nobody else changed what ${as} is about`,
        ).toBe(true);
      if (edit.state === "refused") refused.set(edit.id, as);
    }
    // One place for each block, so that nobody has to look for the rest.
    const places = work.edits.filter((e) => e.state === "refused").map((e) => e.block_id);
    expect(new Set(places).size, why).toBe(places.length);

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
    // The instance refuses to go on from a position it does not have.
    if (snapshot.position >= states.length) {
      void read();
      reading?.arrive();
      await answered();
    }
    check(name);
  }
  const usual = ["teammate", "edit", "arrive", "reply", "feed", "list", "decide"];
  const rare = ["lose", "ghost", "close", "duplicate", "read", "remove", "restore"];
  for (let i = 0; i < 70; i++) await step(pick([...usual, ...usual, ...rare])!);
  // Everything arrives in the end, and the person asks until it does.
  for (let i = 0; work.edits.some((e) => e.state !== "refused") || log[snapshot.position]; i++) {
    expect(i, `seed ${String(seed)} never settles`).toBeLessThan(300);
    for (const { id, state } of work.edits) if (state === "unknown") queue.retry(id);
    for (const name of ["arrive", "reply", "list", "feed"]) await step(name);
  }
  expect(looks(shown(list(), work.edits)), at("the end")).toEqual(looks(Object.values(now())));
  return { accepted: done.size, refused: work.edits.length };
}

test("an edit is always saved, on its way or up to the person who made it", async () => {
  let accepted = 0;
  let refused = 0;
  for (let seed = 0; seed < 1500; seed++) {
    const end = await play(seed);
    accepted += end.accepted;
    refused += end.refused;
  }
  // The sequences are of no use unless both happen often.
  expect(accepted).toBeGreaterThan(1500);
  expect(refused).toBeGreaterThan(300);
});
