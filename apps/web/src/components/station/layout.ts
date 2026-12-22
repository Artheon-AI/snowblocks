import type { components } from "@snowblocks/api-client";

import type { Point } from "./live";
import type { Block, Problem } from "./pending";
import { createQueue, type Queued } from "./queue";

/** A member's arrangement as the instance keeps it, see `015_layouts.sql`. */
export type Layout = components["schemas"]["Layout"];
export type Entry = components["schemas"]["LayoutEntry"];
export type Folder = components["schemas"]["Folder"];
type Arrangement = Pick<Layout, "entries" | "changed">;

export const idOf = (entry: Entry) => ("block" in entry ? entry.block : entry.folder.folder_id);
export const blocksIn = (entries: Entry[]) =>
  entries.flatMap((e) => ("block" in e ? [e.block] : e.folder.blocks));
const idsIn = (entries: Entry[]) =>
  entries.flatMap((e) => ("block" in e ? [e.block] : [e.folder.folder_id, ...e.folder.blocks]));
/** The folder a block is in, if it is in one. */
export const folderOf = (entries: Entry[], id: string) =>
  entries.flatMap((e) => ("folder" in e ? [e.folder] : [])).find((f) => f.blocks.includes(id));

/**
 * The one place that fits a layout to the installed blocks. Each is there exactly
 * once: where the member put it, or else at the end in the order they were added.
 * Blocks that were removed are left out, and so is a folder without any.
 */
export function fitted(entries: Entry[], blocks: Pick<Block, "block_id">[]): Entry[] {
  const left = new Set(blocks.map((b) => b.block_id));
  const kept = entries.flatMap((entry): Entry[] => {
    if ("block" in entry) return left.delete(entry.block) ? [entry] : [];
    const inside = entry.folder.blocks.filter((id) => left.delete(id));
    return inside.length ? [{ folder: { ...entry.folder, blocks: inside } }] : [];
  });
  return [...kept, ...Array.from(left, (block) => ({ block }))];
}

/**
 * What a person did, and not what the rail looked like then. It can be done again
 * to a rail that another device or a teammate has changed since.
 */
export type Act =
  /** Put a block or a folder behind the first of `after` that is still there, or in front. */
  | { place: string; folder: string | undefined; after: string[] | "last" }
  /** Make a folder where `onto` is, of both. Without it, of one block where that is. */
  | { group: string; onto: string | undefined; folder: string }
  | { dress: string; name: string; paint: Folder["paint"] }
  | { ungroup: string }
  | { reset: true };

/** What an act changes, by ID. */
function touched(act: Act, entries: Entry[]): string[] {
  if ("place" in act) return [act.place];
  if ("group" in act) return [act.group, act.folder, ...(act.onto ? [act.onto] : [])];
  if ("dress" in act) return [act.dress];
  if ("reset" in act) return idsIn(entries);
  const folder = entries.find((e) => idOf(e) === act.ungroup);
  return folder ? idsIn([folder]) : [];
}

function lift(entries: Entry[], id: string) {
  return entries.flatMap((entry): Entry[] => {
    if (idOf(entry) === id) return [];
    if ("block" in entry) return [entry];
    return [{ folder: { ...entry.folder, blocks: entry.folder.blocks.filter((b) => b !== id) } }];
  });
}
function insert<T>(all: T[], item: T, after: string[] | "last", id: (one: T) => string) {
  if (after === "last") return [...all, item];
  const known = all.map(id);
  const behind = after.find((one) => known.includes(one));
  return all.toSpliced(behind ? known.indexOf(behind) + 1 : 0, 0, item);
}

/**
 * The rail after an act, or the same one if there is nothing left to do it to. Doing
 * it twice is the same as once, because a lost answer leaves open whether it was saved.
 */
export function perform(entries: Entry[], act: Act, blocks: Pick<Block, "block_id">[]): Entry[] {
  const known = new Set(idsIn(entries));
  let next = entries;
  if ("reset" in act) next = fitted([], blocks);
  else if ("dress" in act) {
    const { dress, name, paint } = act;
    next = entries.map((e): Entry =>
      "folder" in e && e.folder.folder_id === dress
        ? { folder: { ...e.folder, name, paint: paint ?? null } }
        : e,
    );
  } else if ("ungroup" in act)
    next = entries.flatMap((e) =>
      "folder" in e && e.folder.folder_id === act.ungroup
        ? e.folder.blocks.map((block) => ({ block }))
        : [e],
    );
  else if ("place" in act) {
    const { place, folder, after } = act;
    if (!known.has(place) || (folder && !known.has(folder))) return entries;
    const lifted = entries.find((e) => idOf(e) === place) ?? { block: place };
    const rest = lift(entries, place);
    if (!folder) next = insert(rest, lifted, after, idOf);
    else if ("folder" in lifted) return entries;
    else
      next = rest.map((e) =>
        "folder" in e && e.folder.folder_id === folder
          ? { folder: { ...e.folder, blocks: insert(e.folder.blocks, place, after, String) } }
          : e,
      );
  } else {
    const { group, onto = group } = act;
    if (!known.has(group) || !known.has(onto)) return entries;
    const into = folderOf(entries, onto);
    // Folders go one level deep, so the other block's own folder takes this one too.
    if (into && (onto !== group || into.folder_id === act.folder))
      return perform(entries, { place: group, folder: into.folder_id, after: "last" }, blocks);
    const folder: Entry = {
      folder: { folder_id: act.folder, name: "New folder", paint: null, blocks: [onto] },
    };
    if (into) next = insert(lift(entries, group), folder, [into.folder_id], idOf);
    else {
      if (onto !== group) folder.folder.blocks.push(group);
      next = entries.map((e) => (idOf(e) === onto ? folder : e));
      if (onto !== group)
        next = next.flatMap((e): Entry[] => (e === folder ? [e] : lift([e], group)));
    }
  }
  next = next.filter((e) => "block" in e || e.folder.blocks.length);
  return JSON.stringify(next) === JSON.stringify(entries) ? entries : next;
}

// ------------------------------------------------------------------ what a control does

const spot = (entries: Entry[], id: string) => {
  const folder = folderOf(entries, id);
  const beside = folder ? folder.blocks : entries.map(idOf);
  return { folder: folder?.folder_id, beside, at: beside.indexOf(id) };
};
/** Where something is among those beside it, counted from 1. */
export function standing(entries: Entry[], id: string) {
  const { beside, at } = spot(entries, id);
  return { at: at + 1, of: beside.length, folder: folderOf(entries, id) };
}
/** Everything in front of a place, nearest first, so that some of it is still there later. */
const before = (beside: string[], at: number, id: string) =>
  beside
    .slice(0, at)
    .filter((other) => other !== id)
    .toReversed();

export type Move = "first" | "up" | "down" | "last" | "out" | { into: string };
/** Move to: what dragging does, for a menu. */
export function moved(entries: Entry[], id: string, to: Move): Act {
  if (typeof to === "object") return { place: id, folder: to.into, after: "last" };
  const { folder, beside, at } = spot(entries, id);
  if (to === "out") {
    const ids = entries.map(idOf);
    const after = folder ? before(ids, ids.indexOf(folder) + 1, id) : before(ids, at, id);
    return { place: id, folder: undefined, after };
  }
  if (to === "last") return { place: id, folder, after: "last" };
  const target = { first: 0, up: at - 1, down: at + 2 }[to];
  return { place: id, folder, after: before(beside, Math.max(0, target), id) };
}

export type Drop = { target: string; zone: "before" | "after" | "into" };
/** What a release does. Onto a block makes a folder of the two, onto a folder adds to it. */
export function dropped(entries: Entry[], id: string, { target, zone }: Drop): Act {
  const { folder, beside, at } = spot(entries, target);
  if (zone !== "into")
    return { place: id, folder, after: before(beside, zone === "before" ? at : at + 1, id) };
  return entries.some((e) => "folder" in e && e.folder.folder_id === target)
    ? moved(entries, id, { into: target })
    : { group: id, onto: target, folder: crypto.randomUUID() };
}

// ------------------------------------------------------------------ until it is saved

/** An act that is not known to be saved. */
export type Arranging = Queued & {
  act: Act;
  /** What had changed each thing last when the person did this. */
  saw: Layout["changed"];
  /** The version it is checked against, and the layout to save. Set when it is sent. */
  version: number;
  /** What both rely on. */
  seen: Point[];
  layout?: Arrangement;
  problem?: Problem | "superseded";
};

/** What a member did here, as far as it is not known to be saved. */
export type Rail = {
  /** In the order they did it. */
  acts: Arranging[];
  /**
   * Every act of theirs on this page, by ID. One they stopped asking about may still
   * arrive. It is no news to a later one, as an act on another device would be.
   */
  made: string[];
};

const isArranged = (changed: Layout["changed"], { id }: Arranging) =>
  Object.values(changed).includes(id);
/** Whether another device of this person changed something since they did this. */
const isNews = (
  id: string,
  { changed }: Arrangement,
  { saw }: Arranging,
  made: readonly string[],
) => {
  const last = changed[id];
  return last !== undefined && last !== saw[id] && !made.includes(last);
};

/** The layout with an act on top, or nothing when it has no effect any more. */
function arranged(
  layout: Arrangement,
  arranging: Arranging,
  made: readonly string[],
  blocks: Pick<Block, "block_id">[],
): Arrangement | undefined {
  const now = fitted(layout.entries, blocks);
  const { act, id } = arranging;
  const isLate = (one: string) => isNews(one, layout, arranging, made);
  if (touched(act, now).some(isLate)) return undefined;
  // What was in front of it then and was moved since says nothing about its place now.
  const next =
    "place" in act && act.after !== "last"
      ? { ...act, after: act.after.filter((one) => !isLate(one)) }
      : act;
  const entries = perform(now, next, blocks);
  if (entries === now) return undefined;
  const ids = new Set(idsIn(entries));
  const changed = { ...layout.changed };
  for (const one of [...touched(act, now), ...touched(act, entries)]) changed[one] = id;
  return {
    entries,
    changed: Object.fromEntries(Object.entries(changed).filter(([one]) => ids.has(one))),
  };
}

/** The rail as this person sees it: what is saved, with their own unfinished acts on top. */
export function shownLayout(
  layout: Layout,
  { acts, made }: Rail,
  blocks: Pick<Block, "block_id">[],
): Entry[] {
  const open = acts.filter((a) => a.state !== "refused");
  const result = open.reduce<Arrangement>(
    (now, one) =>
      isArranged(layout.changed, one) ? now : (arranged(now, one, made, blocks) ?? now),
    layout,
  );
  return fitted(result.entries, blocks);
}

type Page = {
  rail: () => Rail;
  update: (change: (rail: Rail) => Rail) => void;
  /** The layout that is saved now, and the blocks, if this page knows them. */
  saved: () => { layout: Layout; blocks: Block[]; whole: boolean; seen: Point[] } | undefined;
  /** Nothing is returned for one that is saved. By then it has left the queue. */
  send: (arranging: Arranging) => Promise<Problem | undefined>;
  reread: () => Promise<unknown>;
};

/**
 * One member's acts on their own rail, for the queue that edits to blocks use too.
 * There is nobody to disagree with, so no act is ever left for the person to decide
 * between two versions. It is done again on top of whatever is saved by then. Only
 * when another device of theirs changed the same thing meanwhile does it give way, and
 * after a restore it is theirs to do again, because their rail may be another one now.
 */
export function layoutQueue({ rail, update, saved, send, reread }: Page) {
  const queue = createQueue<Arranging, Problem | "superseded">({
    all: () => rail().acts,
    update: (change) => update((now) => ({ ...now, acts: change(now.acts) })),
    record: () => "layout",
    ready(arranging) {
      if (arranging.lost) return "restored";
      const now = saved();
      // Another device may have placed a block that this page is yet to hear of. It
      // would lose its place in a layout made without it.
      if (!now?.whole) return undefined;
      const { layout, blocks, seen } = now;
      const next = arranged(layout, arranging, rail().made, blocks);
      return next ? { ...arranging, version: layout.version, seen, layout: next } : "superseded";
    },
    async send(arranging) {
      const problem = await send(arranging);
      if (problem !== "layout_changed") return problem;
      // Another device was first. What it saved decides, see `verdict`.
      await reread();
      return "unknown";
    },
    async reconsider({ lost }, problem) {
      if (problem === "restored" && !lost) await reread();
      return problem;
    },
    verdict(arranging) {
      const layout = saved()?.layout;
      if (!layout) return undefined;
      if (isArranged(layout.changed, arranging)) return "saved";
      if (arranging.lost) return undefined;
      // An instance accepts an act only on top of the version it was sent for. With
      // another one saved, that request cannot do anything any more.
      return layout.version === arranging.version ? undefined : "unsent";
    },
    refuse: (acts, id, problem) =>
      problem === "superseded"
        ? acts.filter((a) => a.id !== id)
        : // Said once, however many there were.
          acts.flatMap((a) =>
            a.id === id ? [{ ...a, state: "refused", problem }] : a.state === "refused" ? [] : [a],
          ),
    giveUp: (acts, id) => acts.filter((a) => a.id !== id),
  });
  return {
    act(act: Act) {
      const id = crypto.randomUUID();
      const saw = saved()?.layout.changed ?? {};
      const arranging: Arranging = { id, state: "waiting", act, saw, version: 0, seen: [] };
      update((now) => ({ ...now, made: [...now.made, id] }));
      // A newer act makes up for one that was refused.
      queue.add(arranging, (acts) => [...acts.filter((a) => a.state !== "refused"), arranging]);
    },
    look: queue.look,
    retry: queue.retry,
    askAgain: queue.askAgain,
    discard: queue.discard,
  };
}
