import type { components } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";

import { blocksIn, layoutQueue, newer, type Arranging, type Layout, type Rail } from "./layout";
import type { Point, Snapshot } from "./live";
import { createQueue, first, type Queued } from "./queue";

export type Block = components["schemas"]["Block"];
export type Change = components["schemas"]["BlockChange"];
/** Why a change did not finish. After "unknown" it may have been saved. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";
/** What a person can choose for a block. */
export type Details = Pick<Block, "name" | "destination" | "paint" | "glyph">;
export type Field = keyof Details;

/** For each field, the values there that are no news to the person. */
export type Seen = { [F in Field]?: readonly Details[F][] };

/** An edit that is not known to be saved. */
export type Edit = Queued & {
  block_id: string;
  /** The block as the person had it on screen. Someone may remove it since. */
  before: Block;
  set: Partial<Details>;
  /**
   * What the person saw in those fields, and what earlier edits of theirs may have
   * left there. Anything else is news to them.
   */
  saw: Seen;
  /** The saved version it is checked against, and what that relies on. Both stay once sent. */
  version: number;
  seen: Point[];
  problem?: Problem;
  /** Earlier refused edits to the same block that became part of this one. */
  joined?: string[];
};
/** What only the reply to it said was saved. `by` is the mark of the point that stands for it. */
type Replied = { by: string } & (
  | { edit: Edit }
  | { arranging: Arranging }
  | { block_id: string; name: string; was: "added" | "removed" }
);
/** Something a restore undid that was finished here, so nothing on screen would say so. */
export type Undone = { block_id: string; name: string; was: "added" | "removed" };
/** What this page did, as far as the list does not say it yet. */
export type Work = {
  /** Answers that may be ahead of the list: a block, or null once anyone removed it. */
  confirmed: Record<string, Block | null>;
  /** Blocks among those that the instance said it does not have, without naming a change. */
  missing: string[];
  /** In the order they were made. */
  edits: Edit[];
  /** The newest layout an answer brought. The list may be ahead of it by now. */
  layout?: Layout | undefined;
  /** What the person did to their own rail. */
  rail: Rail;
  /**
   * Every point in the instance's history that this page relies on, with its list. Each
   * request names them, and an answer proves those it was asked with. It is one point,
   * except while answers overlap. See `relied` for how many a request can name.
   */
  seen: Point[];
  /**
   * What no list and no change told of yet, in the order of the replies. The instance can
   * go back to a copy from before it, and the page only learns that when it asks next.
   */
  replied: Replied[];
  /**
   * What each addition and removal relies on, by operation, until the instance answers it.
   * They wait in a window of their own and not among the edits.
   */
  asked: Record<string, Point[]>;
  /** Counts the complete lists that this page has read. */
  lists: number;
  /** Counts the histories that this page has followed. A restored instance starts another. */
  history: number;
  /** The person was not told yet that the last one ended, and what went with it. */
  restored: boolean;
  undone: Undone[];
};
export const noWork: Work = {
  ...{ confirmed: {}, missing: [], edits: [], rail: { acts: [], made: [] } },
  ...{ seen: [], replied: [], asked: {}, lists: 0, history: 0, restored: false, undone: [] },
};

/** A block as every view shows it. */
export type Shown = Block & {
  /** Whether it includes, or waits for, something that is not known to be saved. */
  progress?: "saving" | "unconfirmed";
  /** The address is one that nobody has confirmed. */
  unsavedAddress?: boolean;
};

/**
 * What is saved: the last complete list, with the answers it does not cover yet.
 * They stay apart from it, because its position promises every change up to it and
 * there may be others in between. A removed block never comes back in the same history,
 * so no list brings it back either.
 */
export function saved({ position, blocks }: Snapshot, { confirmed }: Work): Block[] {
  const newer = Object.values(confirmed).flatMap((b) => (b && b.version > position ? [b] : []));
  return [
    ...blocks
      .filter((b) => confirmed[b.block_id] !== null)
      .map((b) => newer.find((n) => n.block_id === b.block_id) ?? b),
    ...newer.filter((n) => !blocks.some((b) => b.block_id === n.block_id)),
  ];
}

/** This member's layout as it is saved, by the same two sources. Its version says which is newer. */
export const savedLayout = ({ layout }: Snapshot, { layout: told }: Work): Layout =>
  newer(layout, told);

const fieldsOf = (edit: { set: Partial<Details> }) => Object.keys(edit.set) as Field[];
/** Whether a value saved in a field is one the person has not seen there. */
export const isNews = (field: Field, block: Details, saw: Seen) =>
  !(saw[field] as readonly unknown[] | undefined)?.includes(block[field]);
/** Whether nobody saved anything else where this edit goes. The instance checks the same. */
export const fits = (edit: Edit, block: Details) =>
  fieldsOf(edit).every((f) => block[f] === edit.set[f] || !isNews(f, block, edit.saw));
/** Whether an instance could accept these values. It decides, but nothing it refuses shows. */
function plausible({ name, destination }: Partial<Details>) {
  const url = destination === undefined ? undefined : URL.parse(destination);
  return (
    (name === undefined ||
      (!!name.trim() && Array.from(name.trim()).length <= 100 && !/\p{Cc}/u.test(name))) &&
    (url === undefined ||
      (!!url && /^https?:$/.test(url.protocol) && !url.username && !url.password))
  );
}

/**
 * What every view shows: the saved blocks with each unfinished edit on top that
 * could still be saved. One that no longer fits never hides what someone else saved.
 */
export function shown(blocks: Block[], edits: Edit[]): Shown[] {
  const open = edits.filter((e) => e.state !== "refused");
  if (!open.length) return blocks;
  return blocks.map((block) => {
    const own = open.filter((e) => e.block_id === block.block_id);
    if (!own.length) return block;
    let next: Shown = block;
    for (const edit of own)
      if (plausible(edit.set) && fits(edit, next)) next = { ...next, ...edit.set };
    const progress = own.some((e) => e.state === "unknown")
      ? "unconfirmed"
      : own.some((e) => e.slow)
        ? "saving"
        : undefined;
    return {
      ...next,
      ...(progress && { progress }),
      unsavedAddress: next.destination !== block.destination,
    };
  });
}

/**
 * Whether the saved block proves an edit that nobody answered. It names no operations,
 * so it must hold everything the edit asked for, saved since.
 */
const proves = (block: Block, edit: Edit) =>
  block.version > edit.version && fieldsOf(edit).every((f) => block[f] === edit.set[f]);

/** Take in what an operation did, from its reply or from the feed, whichever comes first. */
export function confirm(work: Work, change: Change, position: number): Work {
  if ("layout" in change) {
    const acts = work.rail.acts.filter((a) => a.id !== change.operation_id);
    const layout = newer(work.layout, change.layout);
    return { ...work, layout, rail: { ...work.rail, acts } };
  }
  const edits = work.edits.filter((e) => e.id !== change.operation_id);
  const id = "removed" in change ? change.removed : change.block.block_id;
  const known = work.confirmed[id];
  const old =
    known === null ||
    ("block" in change &&
      // A retry answers with what it did at the time, which may be old news.
      (change.position <= position || (known && known.version >= change.block.version)));
  if ("removed" in change && work.missing.includes(id))
    work = { ...work, missing: work.missing.filter((m) => m !== id) };
  if (old && edits.length === work.edits.length) return work;
  return {
    ...work,
    edits,
    confirmed: old
      ? work.confirmed
      : { ...work.confirmed, [id]: "removed" in change ? null : change.block },
  };
}

/** As many points as the instance looks up for one request, see `MOST_POINTS` in `blocks.rs`. */
export const MOST_POINTS = 50;
/**
 * The points to name in a request. There is rarely more than one. Only replies that
 * overlap add any, one for each block that the person changed at the same moment. If they
 * ever are too many, the others are named as soon as an answer proved these.
 */
export const relied = ({ seen }: Pick<Work, "seen">, most = MOST_POINTS): Point[] =>
  seen.length <= most ? seen : seen.toSorted((a, b) => b.position - a.position).slice(0, most);

/**
 * What an operation from before a restore relies on once the page knows of that: also all
 * that the page was told until then. The copy can end exactly where the operation was made
 * from. To the instance it would look new, and what the restore took back would be saved
 * again without a word. One that the copy holds is recognised before anyone looks at this.
 */
function ended(seen: Point[], until: Point[]): Point[] {
  const marks = new Set(seen.map((p) => p.mark));
  return relied({ seen: [...seen, ...until.filter((p) => !marks.has(p.mark))] });
}

/**
 * What an answer means. The instance answered at `point`, after it found all of `asked` in
 * its history, so from here on that point stands for them. What is further on, or was told
 * meanwhile, stays beside it.
 *
 * A list or a batch of changes also tells what is saved up to there. A reply tells of one
 * operation only, so what other replies said is still to be proved.
 */
function proven(work: Work, asked: Point[], { position, mark }: Point, reply = false): Work {
  const rest = work.seen.filter(
    (p) => p.mark !== mark && (p.position > position || !asked.includes(p)),
  );
  // Nothing happened, so nothing is drawn again.
  if (!rest.length && work.seen.length === 1 && work.seen[0]!.mark === mark && !work.replied.length)
    return work;
  const open = new Set(rest.map((p) => p.mark));
  const replied = work.replied.flatMap((r) =>
    open.has(r.by) ? [r] : reply ? [{ ...r, by: mark }] : [],
  );
  return { ...work, replied, seen: [...rest, { position, mark }] };
}

/** Go on with this work from a list that was resumed with `changes`, before a page shows it. */
export function resumed(work: Work, asked: Point[], answer: Point & { changes: Change[] }): Work {
  const next = answer.changes.reduce((all, c) => confirm(all, c, answer.position), work);
  return proven(next, asked, answer);
}

const without = <T extends object>(values: T, fields: string[]) =>
  Object.fromEntries(Object.entries(values).filter(([f]) => !fields.includes(f))) as T;

/** Values that are no news either, for the fields that an edit changes. */
function know(edit: Edit, more: (field: Field) => readonly unknown[]): Edit {
  const saw = fieldsOf(edit).map((f) => [f, [...new Set([...edit.saw[f]!, ...more(f)])]]);
  return { ...edit, saw: Object.fromEntries(saw) as Seen };
}

/**
 * Take an edit out of the way of those after it. The next one to a field was made on
 * top of its value. That may not be there, so what was there before is no news either.
 */
function withdraw(edits: Edit[], edit: Edit): Edit[] {
  const left = new Set(fieldsOf(edit));
  return edits.flatMap((e) => {
    if (e === edit) return [];
    if (e.block_id !== edit.block_id || e.state === "refused") return [e];
    return [know(e, (f) => (left.delete(f) ? edit.saw[f]! : []))];
  });
}

/**
 * Note that an edit was not saved. What the person wanted is kept in one place for
 * each block, except for what a later edit of theirs replaces.
 */
export function refuse(edits: Edit[], id: string, problem: Problem): Edit[] {
  const at = edits.findIndex((e) => e.id === id);
  const edit = edits[at];
  if (!edit) return edits;
  const others = withdraw(edits, edit);
  const same = others.filter((e) => e.block_id === edit.block_id);
  const before = same.find((e) => e.state === "refused");
  // After a restore an earlier one may be asked about again while this one is on its way.
  // The one made last says what they want.
  const isLater = (e: Edit) => edits.findIndex((one) => one.id === e.id) > at;
  const last = !!before && isLater(before);
  const later = same.flatMap((e) => (e !== before && isLater(e) ? fieldsOf(e) : []));
  const mine = { set: without(edit.set, later), saw: without(edit.saw, later) };
  const [older, newest] = last ? [mine, before] : [before, mine];
  const set = { ...older?.set, ...newest.set };
  if (!Object.keys(set).length) return others;
  const refused: Edit = {
    ...edit,
    ...{ state: "refused", problem, set },
    saw: { ...older?.saw, ...newest.saw },
    ...(before && { joined: [...(before.joined ?? []), before.id] }),
  };
  // It takes the place of the later one, so that a third finds out which was last.
  const place = last ? before : edit;
  return edits.flatMap((e) => {
    if (e === place) return [refused];
    const other = others.find((o) => o.id === e.id);
    return other && other !== before ? [other] : [];
  });
}

/** Forget an edit the person gave up. */
function giveUp(edits: Edit[], id: string): Edit[] {
  const edit = edits.find((e) => e.id === id);
  // Nobody builds on an edit that was refused, because no view shows it.
  return edit?.state === "unknown" ? withdraw(edits, edit) : edits.filter((e) => e !== edit);
}

/**
 * Add an edit. It replaces what it repeats of an earlier one that was refused. What
 * those still on their way leave behind is the person's own, even if they never saw it.
 */
export function enqueue(edits: Edit[], edit: Edit, replaces: string | undefined): Edit[] {
  const kept = edits.flatMap((e) => {
    if (e.state !== "refused" || e.block_id !== edit.block_id) return [e];
    const set = without(e.set, fieldsOf(edit));
    return e.id === replaces || !Object.keys(set).length
      ? []
      : [{ ...e, set, saw: without(e.saw, fieldsOf(edit)) }];
  });
  const own = edits.filter((e) => e.state !== "refused" && e.block_id === edit.block_id);
  return [...kept, know(edit, (f) => own.flatMap((e) => (f in e.set ? [e.set[f]] : [])))];
}

/** The edit a form is about, by the ID it had when the form sent or opened it. */
export const inForm = (edits: Edit[], id: string | undefined) =>
  id === undefined ? undefined : edits.find((e) => e.id === id || e.joined?.includes(id));

/** The edit whose answer this one depends on. That can be the edit itself. */
export const inFront = (edits: Edit[], edit: Edit) =>
  edit.state === "refused" ? edit : (first(edits, (e) => e.block_id === edit.block_id) ?? edit);

/** What the queues need from the page around them. */
export type Page = {
  /** Nothing once this work was dropped with the access to it. */
  work: () => Work | undefined;
  update: (change: (work: Work) => Work) => void;
  /** The last complete list with the changes since, if there is one. */
  snapshot: () => Snapshot | undefined;
  send: (edit: Edit) => Promise<Change | Problem>;
  arrange: (arranging: Arranging) => Promise<Change | Problem>;
  /** Read a complete list and take it in, if the instance answers. */
  reread: () => Promise<unknown>;
};

/** What one person changes in one workspace: its blocks, and their own layout of them. */
export function workQueue({ work, update, snapshot, send, arrange, reread }: Page) {
  const known = () => work() ?? noWork;
  const find = ({ block_id }: Edit) => {
    const list = snapshot();
    return list && saved(list, known()).find((b) => b.block_id === block_id);
  };
  /** Says whether a list arrived. Without one, what is on screen may be long gone. */
  async function read() {
    const { lists } = known();
    await reread();
    return known().lists > lists;
  }
  /**
   * An answer that arrives after the instance was restored may be about what is gone. The
   * same operation then finds out whether it is still there.
   */
  const isOld = (history: number | undefined) =>
    work() !== undefined && work()?.history !== history;
  /** Add or remove a block. It is not queued, so whoever asked waits for the answer. */
  async function ask(
    id: string,
    seen: Point[],
    request: (seen: Point[]) => Promise<Change | Problem>,
  ): Promise<Change | Problem> {
    const history = work()?.history;
    // Trying again repeats the operation, and there may have been a restore in between.
    const now = known().asked[id] ?? seen;
    update((all) => ({ ...all, asked: { ...all.asked, [id]: now } }));
    let outcome = await request(now);
    if (isOld(history)) {
      outcome = await ask(id, seen, request);
      // Checked before anything else, so it does not say what became of the change.
      if (outcome === "unauthorized" || outcome === "forbidden") outcome = "unknown";
    }
    if (outcome !== "unknown") update((all) => ({ ...all, asked: without(all.asked, [id]) }));
    if (typeof outcome !== "string") heard(outcome, now, true);
    return outcome;
  }
  /** Ask for a queued change and take in the reply. Says why, unless it is saved. */
  async function settle({ seen }: { seen: Point[] }, request: () => Promise<Change | Problem>) {
    const history = work()?.history;
    const outcome = await request();
    if (isOld(history)) return "again" as const;
    if (typeof outcome === "string") return outcome;
    heard(outcome, seen);
    return undefined;
  }
  /** The version that an edit is made from now. */
  const at = ({ version }: Block) => ({ version, seen: relied(known()) });
  const queue = createQueue<Edit, Problem>({
    all: () => known().edits,
    update: (change) => update((all) => ({ ...all, edits: change(all.edits) })),
    record: (edit) => edit.block_id,
    ready(edit) {
      if (!snapshot()) return edit;
      const block = find(edit);
      if (!block) return "block_unavailable";
      // The edits before this one changed the block too. Compare with what they left
      // and not with the version they started from, but never pass over anyone else.
      return fits(edit, block) ? { ...edit, ...at(block) } : "block_changed";
    },
    send: (edit) => settle(edit, () => send(edit)),
    reread: read,
    async reconsider(edit, problem) {
      if (problem === "block_unavailable") gone(edit.block_id);
      if (problem !== "block_changed") return problem;
      await read();
      if (!snapshot()) return problem;
      // That list is from another history, and there this edit is up to the person.
      if (known().edits.find((e) => e.id === edit.id)?.lost) return "restored";
      const block = find(edit);
      if (!block) return "block_unavailable";
      // What was in the way may be their own earlier edit, or not be there any more.
      const again = block.version !== edit.version && fits(edit, block);
      return again ? { ...edit, ...at(block) } : problem;
    },
    verdict(edit) {
      if (!snapshot() || edit.lost) return undefined;
      const block = find(edit);
      if (!block) return "block_unavailable";
      return proves(block, edit) ? "saved" : undefined;
    },
    refuse(edits, id, problem) {
      const next = refuse(edits, id, problem);
      const refused = next.find((e) => e.id === id && e.state === "refused");
      const block = problem === "restored" && refused && find(refused);
      // The instance may be back where this is so already. Then there is nothing to offer.
      const isSo = block && fieldsOf(refused).every((f) => block[f] === refused.set[f]);
      return isSo ? next.filter((e) => e !== refused) : next;
    },
    giveUp,
  });
  const layouts = layoutQueue({
    rail: () => known().rail,
    update: (change) => update((all) => ({ ...all, rail: change(all.rail) })),
    saved() {
      const list = snapshot();
      if (!list) return undefined;
      const { confirmed } = known();
      const layout = savedLayout(list, known());
      const blocks = saved(list, known());
      const here = new Set([...blocks.map((b) => b.block_id), ...Object.keys(confirmed)]);
      const whole =
        layout.version <= list.position || blocksIn(layout.entries).every((id) => here.has(id));
      return { layout, blocks, whole, seen: relied(known()) };
    },
    send: (arranging) => settle(arranging, () => arrange(arranging)),
    reread: read,
  });
  function look() {
    queue.look();
    layouts.look();
  }
  /** Take in a change that is in the snapshot now. */
  function applied(change: Change) {
    update((all) => confirm(all, change, snapshot()?.position ?? 0));
    look();
  }
  /**
   * Take in the reply to an operation that was asked for with `asked`. The page relies on
   * it from here on, even if its list is past that position. That may be in another
   * history, where it never happened. Until a list or the changes tell of it too, the page
   * remembers what it was, so that it can ask about it again. That is an edit, an act on
   * their rail or, if `whole`, a block that they added or removed. The reply to an edit that
   * the page has stopped asking about looks just like one to an addition.
   */
  function heard(change: Change, asked: Point[] = [], whole = false) {
    update((all) => {
      const { operation_id: id, mark: by } = change;
      const next = proven(all, asked, change, true);
      const edit = all.edits.find((e) => e.id === id);
      const arranging = all.rail.acts.find((a) => a.id === id);
      const list = snapshot();
      const told = edit
        ? { edit }
        : arranging
          ? { arranging }
          : whole && "removed" in change
            ? {
                ...{ block_id: change.removed, was: "removed" as const },
                name: list && saved(list, all).find((b) => b.block_id === change.removed)?.name,
              }
            : whole && "block" in change
              ? { block_id: change.block.block_id, name: change.block.name, was: "added" as const }
              : undefined;
      if (!told || ("name" in told && !told.name)) return next;
      return { ...next, replied: [...next.replied, { by, ...told } as Replied] };
    });
    applied(change);
  }
  /**
   * The instance said that there is no such block any more. That names no change, so a
   * restored instance may have the block again and nothing here would tell. A new list does.
   */
  function gone(id: string) {
    update((all) =>
      all.confirmed[id] === null
        ? all
        : {
            ...all,
            confirmed: { ...all.confirmed, [id]: null },
            missing: [...all.missing, id],
          },
    );
    look();
    // Without it the page goes on from where it is, and asks for the changes as always.
    void reread().catch(() => undefined);
  }
  return {
    ask,
    heard,
    applied,
    gone,
    /**
     * Call before asking what is saved, and `answered` once a list or changes arrived.
     * The answer is in one history with everything named in `seen`, and stands for all of
     * it up to there, see `proven`.
     *
     * Or the instance has another history, as after a restored backup. Then nothing the
     * page was told holds, and the new list is on screen by now. The instance decides
     * about what is on its way, and the person about what was not sent.
     */
    asking() {
      const { missing } = known();
      const seen = relied(known());
      function answered(answer: Point & { restored?: boolean; blocks?: Block[] }) {
        const { restored = false, blocks = [] } = answer;
        const count = answer.blocks ? 1 : 0;
        const { position, mark } = answer;
        const there = (id: string) => blocks.some((b) => b.block_id === id);
        if (!restored)
          return update((all) => {
            const proved = proven(all, seen, answer);
            const next = count ? { ...proved, lists: proved.lists + count } : proved;
            // Missing before this page asked, and there all the same.
            const back = all.missing.filter((id) => missing.includes(id) && there(id));
            if (!back.length) return next;
            const still = all.missing.filter((id) => !back.includes(id));
            return { ...next, missing: still, confirmed: without(all.confirmed, back) };
          });
        update(({ edits, rail, history, replied, undone, asked, lists, seen: until }) => {
          const lose = <E extends Queued & { seen: Point[] }>(all: E[]) =>
            all.map((e) =>
              e.state === "refused" ? e : { ...e, lost: true, seen: ended(e.seen, until) },
            );
          // Finished before the others were sent. Only the instance knows whether it still is.
          const reopen = <E extends Queued & { seen: Point[] }>(e: E): E => ({
            ...e,
            ...{ state: "waiting", retried: true, slow: false, lost: true },
            seen: ended(e.seen, until),
          });
          return {
            ...{ confirmed: {}, missing: [], layout: undefined, seen: [{ position, mark }] },
            ...{ history: history + 1, restored: true, replied: [], lists: lists + count },
            asked: Object.fromEntries(
              Object.entries(asked).map(([id, seen]) => [id, ended(seen, until)]),
            ),
            edits: [
              ...replied.flatMap((r) => ("edit" in r ? [reopen(r.edit)] : [])),
              ...lose(edits),
            ],
            rail: {
              ...rail,
              acts: [
                ...replied.flatMap((r) => ("arranging" in r ? [reopen(r.arranging)] : [])),
                ...lose(rail.acts),
              ],
            },
            undone: [
              ...undone,
              ...replied.flatMap((r) =>
                "was" in r && there(r.block_id) === (r.was === "removed")
                  ? [{ block_id: r.block_id, name: r.name, was: r.was }]
                  : [],
              ),
            ],
          };
        });
        queue.askAgain();
        layouts.askAgain();
        look();
      }
      return { seen, answered };
    },
    /** Which history the page is in, or nothing once its work was dropped. */
    history: () => work()?.history,
    /** The person read that the instance was restored. */
    noted: () => update((all) => ({ ...all, restored: false, undone: [] })),
    /** Settle what the snapshot now on screen decides. */
    look,
    /** This person's own rail. */
    layouts,
    /** Change some fields of a block. Returns the name of the edit. */
    edit: (before: Block, set: Partial<Details>, saw: Seen, replaces?: string) => {
      const id = crypto.randomUUID();
      const { block_id, version } = before;
      const seen = relied(known());
      const edit: Edit = { id, block_id, before, version, seen, set, saw, state: "waiting" };
      queue.add(edit, (edits) => enqueue(edits, edit, replaces));
      return id;
    },
    retry: queue.retry,
    discard: queue.discard,
    /** The person removed the block, and with it whatever they still wanted for it. */
    removed: (id: string) =>
      update((all) => ({ ...all, edits: all.edits.filter((e) => e.block_id !== id) })),
  };
}

type Context = components["schemas"]["WorkspaceContext"];
/**
 * Where one membership's work is kept. It outlasts the page that shows it, so that
 * an answer finds its edit after the person went to another workspace and back.
 */
export const workKey = (context: Context) => ["work", context] as const;
/** Drop the work of every membership that this person no longer has. */
export function forgetWork(cache: QueryClient, ended: (context: Context) => boolean) {
  cache.removeQueries({
    queryKey: ["work"],
    predicate: ({ queryKey }) => ended((queryKey as ReturnType<typeof workKey>)[1]),
  });
}
