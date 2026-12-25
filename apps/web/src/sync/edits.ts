import { newer, type Layout } from "./layout";
import type { Point, Snapshot } from "./live";
import { first } from "./queue";
import {
  isShared,
  WORKSPACE,
  type Block,
  type Change,
  type Details,
  type Editable,
  type Field,
  type Problem,
  type Seen,
} from "./types";
import type { Edit, Work } from "./work";

/** A block, or the name of the workspace, as every view shows it. */
export type Shown<R extends Editable = Block> = R & {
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
  const stays = (b: Block) => {
    const now = newer.find((n) => n.block_id === b.block_id) ?? b;
    return isShared(b, now) ? [] : [now];
  };
  const kept = blocks.filter((b) => confirmed[b.block_id] !== null).flatMap(stays);
  return [...kept, ...newer.filter((n) => !kept.includes(n))];
}

/** This member's layout as it is saved, by the same two sources. Its version says which is newer. */
export const savedLayout = ({ layout }: Snapshot, { layout: told }: Work): Layout =>
  newer(layout, told);

/** The name of the workspace as it is saved, by the same two sources, as an edit needs it. */
export const savedName = ({ workspace }: Snapshot, { named }: Work): Editable => ({
  block_id: WORKSPACE,
  ...newer(workspace, named),
});
/** What an edit is about, as it is saved. Nothing if that is a block that is gone. */
export const savedAt = (list: Snapshot, work: Work, id: string): Editable | undefined =>
  id === WORKSPACE ? savedName(list, work) : saved(list, work).find((b) => b.block_id === id);

export const fieldsOf = (edit: { set: Partial<Details> }) => Object.keys(edit.set) as Field[];
/** Whether a value saved in a field is one the person has not seen there. */
export const isNews = (field: Field, block: Partial<Details>, saw: Seen) =>
  !(saw[field] as readonly unknown[] | undefined)?.includes(block[field]);
/**
 * Whether nobody saved anything else where this edit goes, and it is still for whom it was made.
 * The instance checks the same.
 */
export const fits = (edit: Edit, block: Partial<Block>) =>
  !isShared(edit.before, block) &&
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
export function shown<R extends Editable>(blocks: R[], edits: Edit[]): Shown<R>[] {
  const open = edits.filter((e) => e.state !== "refused");
  if (!open.length) return blocks;
  return blocks.map((block) => {
    const own = open.filter((e) => e.block_id === block.block_id);
    if (!own.length) return block;
    let next: Shown<R> = block;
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
export const proves = (block: Editable, edit: Edit) =>
  block.version > edit.version && fieldsOf(edit).every((f) => block[f] === edit.set[f]);

/** Take in what an operation did, from its reply or from the feed, whichever comes first. */
export function confirm(work: Work, change: Change, position: number): Work {
  if ("layout" in change) {
    const acts = work.rail.acts.filter((a) => a.id !== change.operation_id);
    const layout = newer(work.layout, change.layout);
    return { ...work, layout, rail: { ...work.rail, acts } };
  }
  const edits = work.edits.filter((e) => e.id !== change.operation_id);
  if ("workspace" in change) return { ...work, edits, named: newer(work.named, change.workspace) };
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

/** As many points as the instance looks up for one request, see `MOST_POINTS` in `blocks/records.rs`. */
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
export function ended(seen: Point[], until: Point[]): Point[] {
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
export function proven(work: Work, asked: Point[], { position, mark }: Point, reply = false): Work {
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

export const without = <T extends object>(values: T, fields: string[]) =>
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
    // Some of it may still be from when the block was only theirs.
    ...(older && "before" in older && older.before.personal && { before: older.before }),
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
export function giveUp(edits: Edit[], id: string): Edit[] {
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
