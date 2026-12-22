import type { components } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";

import type { Snapshot } from "./live";

export type Block = components["schemas"]["Block"];
export type Change = components["schemas"]["BlockChange"];
/** Why a change did not finish. After "unknown" it may have been saved. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";
/** What a person can choose for a block. */
export type Details = Pick<Block, "name" | "destination" | "paint" | "glyph">;
export type Field = keyof Details;

/** An edit that is not known to be saved. */
export type Edit = {
  /** Names the operation. Trying again repeats it. */
  id: string;
  block_id: string;
  /** The block as the person had it on screen. Someone may remove it since. */
  before: Block;
  set: Partial<Details>;
  /** What the person saw in those fields. Anything else there now is news to them. */
  saw: Partial<Details>;
  /** The saved version it is checked against. It stays the same once sent. */
  version: number;
  /** An edit waits for the ones before it to the same block. */
  state: "waiting" | "sending" | "unknown" | "refused";
  problem?: Problem;
  /** Under way for long enough to say so. */
  slow?: boolean;
  /** Sent again after its outcome was unknown. */
  retried?: boolean;
};
/** What this page did, as far as the list does not say it yet. */
export type Work = {
  /** Answers that may be ahead of the list: a block, or null once anyone removed it. */
  confirmed: Record<string, Block | null>;
  /** In the order they were made. */
  edits: Edit[];
};
export const noWork: Work = { confirmed: {}, edits: [] };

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

const fieldsOf = (edit: Edit) => Object.keys(edit.set) as Field[];
/** Whether nobody saved anything else where this edit goes. The instance checks the same. */
export const fits = (edit: Edit, block: Details) =>
  fieldsOf(edit).every((f) => block[f] === edit.saw[f] || block[f] === edit.set[f]);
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
 * Whether a list proves an edit that nobody answered. A list names no operations,
 * so the block must hold everything the edit asked for, saved since.
 */
export function proven(edit: Edit, blocks: Block[]) {
  const block = blocks.find((b) => b.block_id === edit.block_id);
  return (
    edit.state === "unknown" &&
    !!block &&
    block.version > edit.version &&
    fieldsOf(edit).every((f) => block[f] === edit.set[f])
  );
}

/** Take in what an operation did, from its reply or from the feed, whichever comes first. */
export function confirm(work: Work, change: Change, position: number): Work {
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
    edits,
    confirmed: old
      ? work.confirmed
      : { ...work.confirmed, [id]: "removed" in change ? null : change.block },
  };
}

/** Note that an edit was not saved. What the person wanted is kept in one place for each block. */
export function refuse(work: Work, id: string, problem: Problem): Work {
  const edit = work.edits.find((e) => e.id === id);
  if (!edit) return work;
  const before = work.edits.find((e) => e.state === "refused" && e.block_id === edit.block_id);
  return {
    ...work,
    edits: [
      ...work.edits.filter((e) => e !== edit && e !== before),
      {
        ...edit,
        state: "refused",
        problem,
        set: { ...before?.set, ...edit.set },
        // An earlier edit was not saved, so the later one saw something that never was.
        saw: { ...edit.saw, ...before?.saw },
      },
    ],
  };
}

/** Add an edit. It replaces what it repeats of an earlier one that was refused. */
export function enqueue(work: Work, edit: Edit, replaces: string | undefined): Work {
  const edits = work.edits.flatMap((e) => {
    if (e.state !== "refused" || e.block_id !== edit.block_id) return [e];
    const left = fieldsOf(e).filter((f) => !(f in edit.set));
    const keep = (values: Partial<Details>): Partial<Details> =>
      Object.fromEntries(left.map((f) => [f, values[f]]));
    return e.id === replaces || !left.length ? [] : [{ ...e, set: keep(e.set), saw: keep(e.saw) }];
  });
  return { ...work, edits: [...edits, edit] };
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
