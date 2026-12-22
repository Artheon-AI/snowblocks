import type { components } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";

import { blocksIn, layoutQueue, type Arranging, type Layout, type Rail } from "./layout";
import type { Snapshot } from "./live";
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
  /** The saved version it is checked against. It stays the same once sent. */
  version: number;
  problem?: Problem;
  /** Earlier refused edits to the same block that became part of this one. */
  joined?: string[];
};
/** What this page did, as far as the list does not say it yet. */
export type Work = {
  /** Answers that may be ahead of the list: a block, or null once anyone removed it. */
  confirmed: Record<string, Block | null>;
  /** In the order they were made. */
  edits: Edit[];
  /** The newest layout an answer brought. The list may be ahead of it by now. */
  layout?: Layout | undefined;
  /** What the person did to their own rail. */
  rail: Rail;
};
export const noWork: Work = { confirmed: {}, edits: [], rail: { acts: [], made: [] } };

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
 * there may be others in between. A removed block never comes back, so no list
 * brings it back either.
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
  told && told.version > layout.version ? told : layout;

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
    const { layout, operation_id } = change;
    const acts = work.rail.acts.filter((a) => a.id !== operation_id);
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
  if (old && edits.length === work.edits.length) return work;
  return {
    ...work,
    edits,
    confirmed: old
      ? work.confirmed
      : { ...work.confirmed, [id]: "removed" in change ? null : change.block },
  };
}

const without = <T extends object>(values: T, fields: Field[]) =>
  Object.fromEntries(Object.entries(values).filter(([f]) => !fields.includes(f as Field))) as T;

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
  const edit = edits.find((e) => e.id === id);
  if (!edit) return edits;
  const others = withdraw(edits, edit);
  const same = others.filter((e) => e.block_id === edit.block_id);
  const before = same.find((e) => e.state === "refused");
  const later = same.flatMap((e) => (e === before ? [] : fieldsOf(e)));
  const set = { ...before?.set, ...without(edit.set, later) };
  if (!Object.keys(set).length) return others;
  return [
    ...others.filter((e) => e !== before),
    {
      ...edit,
      state: "refused",
      problem,
      set,
      saw: { ...before?.saw, ...without(edit.saw, later) },
      ...(before && { joined: [...(before.joined ?? []), before.id] }),
    },
  ];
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
  /** Read a complete list and take it in. */
  reread: () => Promise<unknown>;
};

/** What one person changes in one workspace: its blocks, and their own layout of them. */
export function workQueue({ work, update, snapshot, send, arrange, reread }: Page) {
  const known = () => work() ?? noWork;
  const find = ({ block_id }: Edit) => {
    const list = snapshot();
    return list && saved(list, known()).find((b) => b.block_id === block_id);
  };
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
      return fits(edit, block) ? { ...edit, version: block.version } : "block_changed";
    },
    async send(edit) {
      const outcome = await send(edit);
      if (typeof outcome === "string") return outcome;
      heard(outcome);
      return undefined;
    },
    async reconsider(edit, problem) {
      if (problem === "block_unavailable") gone(edit.block_id);
      if (problem !== "block_changed") return problem;
      await reread();
      if (!snapshot()) return problem;
      const block = find(edit);
      if (!block) return "block_unavailable";
      // What was in the way may be their own earlier edit, or not be there any more.
      const again = block.version !== edit.version && fits(edit, block);
      return again ? { ...edit, version: block.version } : problem;
    },
    verdict(edit) {
      if (!snapshot()) return undefined;
      const block = find(edit);
      if (!block) return "block_unavailable";
      // The instance went back to a time before this edit was sent.
      if (block.version < edit.version) return "unsent";
      return proves(block, edit) ? "saved" : undefined;
    },
    refuse,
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
      return { layout, blocks, whole };
    },
    async send(arranging) {
      const outcome = await arrange(arranging);
      if (typeof outcome === "string") return outcome;
      heard(outcome);
      return undefined;
    },
    reread,
  });
  function look() {
    queue.look();
    layouts.look();
  }
  /** Take in what an operation did, whoever tells first. */
  function heard(change: Change) {
    update((all) => confirm(all, change, snapshot()?.position ?? 0));
    look();
  }
  /** The instance said that there is no such block any more. */
  function gone(id: string) {
    update((all) => ({ ...all, confirmed: { ...all.confirmed, [id]: null } }));
    look();
  }
  return {
    heard,
    gone,
    /**
     * Call before asking for a complete list, and the result once it arrived. A list
     * from an earlier position than this page had means that the instance went back,
     * as after a restored backup. Whatever the page was told before is then no longer
     * so. Edits are settled or sent afresh when the list is on screen, see `look`.
     */
    asking() {
      const { confirmed, layout } = known();
      const asked = snapshot()?.position ?? 0;
      return ({ position }: Snapshot) => {
        if (position >= asked) return;
        update((all) => ({
          ...all,
          layout: all.layout === layout ? undefined : all.layout,
          confirmed: Object.fromEntries(
            Object.entries(all.confirmed).filter(([id, b]) => confirmed[id] !== b),
          ),
        }));
      };
    },
    /** Settle what the snapshot now on screen decides. */
    look,
    /** This person's own rail. */
    layouts,
    /** Change some fields of a block. Returns the name of the edit. */
    edit: (before: Block, set: Partial<Details>, saw: Seen, replaces?: string) => {
      const id = crypto.randomUUID();
      const { block_id, version } = before;
      const edit: Edit = { id, block_id, before, version, set, saw, state: "waiting" };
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
