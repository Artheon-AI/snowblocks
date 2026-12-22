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
export const foldersIn = (entries: Entry[]) =>
  entries.flatMap((e) => ("folder" in e ? [e.folder] : []));
/** The folder a block is in, if it is in one. */
export const folderOf = (entries: Entry[], id: string) =>
  foldersIn(entries).find((f) => f.blocks.includes(id));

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

/** Of two layouts in one history, the newer. Whatever tells of one may be old news by now. */
export const newer = <T extends Layout | undefined>(known: T, told: Layout | null | undefined) =>
  told && told.version > (known?.version ?? -1) ? told : known;

/** Where `changed` notes who gave a folder its name and colour, apart from its place. */
const lookOf = (folder: string) => `look:${folder}`;
/**
 * What an act changes, as `changed` names it. A reset is noted by itself and leaves the
 * rest, so that it does not look as if it had placed each block. What another device
 * of theirs asks for then goes on top of it.
 */
function touched(act: Act, entries: Entry[]): string[] {
  if ("place" in act) return [act.place];
  if ("group" in act) return [act.group, act.folder, ...(act.onto ? [act.onto] : [])];
  if ("dress" in act) return [lookOf(act.dress)];
  if ("reset" in act) return ["reset"];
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
  /** The instance said that it did not save this. */
  unsaved?: boolean;
  problem?: Problem | Obstacle;
};
/**
 * Why an act cannot be done on the rail that is saved now. What it is about, or where it
 * was to go, is gone. Or another device of this person did something else with it.
 */
export type Obstacle = "target_gone" | "changed_elsewhere";
/** There is nothing to do, because it is so already. */
type Settled = "settled";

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

/** Whether all that an act needs is there. A folder that is gone needs no removing. */
function canDo(act: Act, entries: Entry[]) {
  const there = new Set(idsIn(entries));
  const needs =
    "place" in act
      ? [act.place, act.folder]
      : "group" in act
        ? [act.group, act.onto]
        : "dress" in act
          ? [act.dress]
          : [];
  return needs.every((one) => one === undefined || there.has(one));
}

/** The layout with an act on top, or why there is none. */
function arranged(
  layout: Arrangement,
  arranging: Arranging,
  made: readonly string[],
  blocks: Pick<Block, "block_id">[],
): Arrangement | Obstacle | Settled {
  const now = fitted(layout.entries, blocks);
  const { act, id } = arranging;
  const isLate = (one: string) => isNews(one, layout, arranging, made);
  // Whoever confirmed a reset wants all of it, whatever another device did. Only one that
  // may have been saved, with another reset since, is not done over what came after.
  const maybeSaved = arranging.layout && !arranging.unsaved;
  if (touched(act, now).some(isLate) && (!("reset" in act) || maybeSaved))
    return "reset" in act ? "settled" : "changed_elsewhere";
  if (!canDo(act, now)) return "target_gone";
  // What was in front of it then and was moved since says nothing about its place now.
  const next =
    "place" in act && act.after !== "last"
      ? { ...act, after: act.after.filter((one) => !isLate(one)) }
      : act;
  const entries = perform(now, next, blocks);
  if (entries === now) return "settled";
  const ids = new Set(["reset", ...idsIn(entries)]);
  for (const { folder_id } of foldersIn(entries)) ids.add(lookOf(folder_id));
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
  const result = open.reduce<Arrangement>((now, one) => {
    const next = isArranged(layout.changed, one) ? now : arranged(now, one, made, blocks);
    return typeof next === "string" ? now : next;
  }, layout);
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
 * between two versions. It is done again on top of whatever is saved by then. It gives way
 * when another device of theirs changed the same thing meanwhile, or when what it needs
 * is gone, and after a restore it is theirs to do again, because their rail may be
 * another one now. They are told each time, unless the rail is as they wanted it anyway.
 */
export function layoutQueue({ rail, update, saved, send, reread }: Page) {
  const queue = createQueue<Arranging, Problem | Obstacle | Settled>({
    all: () => rail().acts,
    update: (change) => update((now) => ({ ...now, acts: change(now.acts) })),
    record: () => "layout",
    ready(arranging) {
      if (arranging.lost) return arranging.retried ? arranging : "restored";
      const now = saved();
      // Another device may have placed a block that this page is yet to hear of. It
      // would lose its place in a layout made without it.
      if (!now?.whole) return undefined;
      const { layout, blocks, seen } = now;
      const next = arranged(layout, arranging, rail().made, blocks);
      if (typeof next === "string") return next;
      return { ...arranging, version: layout.version, seen, layout: next, unsaved: false };
    },
    async send(arranging) {
      const problem = await send(arranging);
      if (problem !== "layout_changed") return problem;
      // Another device was first, so this act is not saved. What is decides whether it can
      // be done again, see `verdict`. One from before a restore is not.
      const { id } = arranging;
      const change = (acts: Arranging[]) =>
        acts.map((a) => (a.id === id ? { ...a, unsaved: true } : a));
      update((now) => ({ ...now, acts: change(now.acts) }));
      await reread();
      return rail().acts.find((a) => a.id === id)?.lost ? "restored" : "unknown";
    },
    async reconsider({ lost }, problem) {
      // Reused is what an instance says that did it in another form, before it was restored.
      if ((problem === "restored" && !lost) || problem === "operation_reused") await reread();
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
    refuse(acts, id, problem) {
      const now = saved();
      const act = acts.find((a) => a.id === id);
      if (!act) return acts;
      function isSo(one: Arranging) {
        if (!now) return false;
        const { layout, blocks } = now;
        const entries = fitted(layout.entries, blocks);
        return (
          isArranged(layout.changed, one) ||
          (canDo(one.act, entries) && perform(entries, one.act, blocks) === entries)
        );
      }
      if (
        problem === "settled" ||
        ((problem === "restored" || problem === "operation_reused") && isSo(act))
      )
        return acts.filter((a) => a !== act);
      // Said once, however many there were.
      return acts.flatMap((a): Arranging[] =>
        a === act ? [{ ...a, state: "refused", problem }] : a.state === "refused" ? [] : [a],
      );
    },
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
