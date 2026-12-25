import type { components } from "@snowblocks/api-client";

import type { Point } from "./live";
import type { Queued } from "./queue";
import type { Block, Problem } from "./types";

/** A member's arrangement as the instance keeps it, see `003_blocks.sql`. */
export type Layout = components["schemas"]["Layout"];
export type Entry = components["schemas"]["LayoutEntry"];
export type Folder = components["schemas"]["Folder"];
/** Where each block is: on the rail, in this order and these folders, or off it. */
export type Places = Pick<Layout, "entries" | "off">;
type Arrangement = Places & Pick<Layout, "changed">;

/** What a layout has to know of a block. */
type Installed = Pick<Block, "block_id"> & Partial<Pick<Block, "personal">>;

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
 * once: where the member put it, off the rail if they took it off, or else at the end in
 * the order they were added. Blocks that were removed are left out, and so is a folder without any.
 */
export function fitted(layout: Places, blocks: Installed[]): Places {
  const left = new Set(blocks.map((b) => b.block_id));
  const kept = layout.entries.flatMap((entry): Entry[] => {
    if ("block" in entry) return left.delete(entry.block) ? [entry] : [];
    const inside = entry.folder.blocks.filter((id) => left.delete(id));
    return inside.length ? [{ folder: { ...entry.folder, blocks: inside } }] : [];
  });
  const off = layout.off.filter((id) => left.delete(id));
  return { entries: [...kept, ...Array.from(left, (block) => ({ block }))], off };
}

/**
 * The rail that nobody arranged: every block in the order they were added. Those that are only
 * this member's come last, so that everyone's rail starts the same.
 */
export const unarranged = (blocks: Installed[]) =>
  fitted({ entries: [], off: [] }, [
    ...blocks.filter((b) => !b.personal),
    ...blocks.filter((b) => b.personal),
  ]);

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
  | { takeOff: string }
  /** Bring a block back, to the end or to where it was. */
  | { back: string; to?: Spot }
  /** Save where a block is as they see it, before everyone gets it and it is new to the others. */
  | { keep: string }
  | { reset: true };

/** Where a block was on the rail. */
type Spot = {
  /** Its folder, as it was then. */
  folder: Folder | undefined;
  /** What was in front of it there, nearest first. */
  after: string[];
  /** What was in front of its folder. */
  outside: string[];
};

/**
 * Of two versions of one layout or name in one history, the newer. Whatever tells of one may
 * be old news by now.
 */
export const newer = <R extends { version: number }, T extends R | undefined>(
  known: T,
  told: R | null | undefined,
) => (told && told.version > (known?.version ?? -1) ? told : known);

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
  if ("takeOff" in act) return [act.takeOff];
  if ("back" in act) return [act.back];
  if ("keep" in act) return [act.keep];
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

/** The rail with a block that was off it. Its folder returns too if it went with the block. */
function returned(entries: Entry[], block: string, to: Spot | undefined): Entry[] {
  if (!to) return [...entries, { block }];
  const { folder, after, outside } = to;
  if (!folder) return insert(entries, { block }, after, idOf);
  if (!entries.some((e) => idOf(e) === folder.folder_id))
    return insert(entries, folder.blocks.length > 1 ? { block } : { folder }, outside, idOf);
  return entries.map((e) =>
    "folder" in e && e.folder.folder_id === folder.folder_id
      ? { folder: { ...e.folder, blocks: insert(e.folder.blocks, block, after, String) } }
      : e,
  );
}

/**
 * The rail after an act, or the same one if there is nothing left to do it to. Doing
 * it twice is the same as once, because a lost answer leaves open whether it was saved.
 */
export function perform(rail: Places, act: Act, blocks: Installed[]): Places {
  const { entries } = rail;
  let { off } = rail;
  const known = new Set(idsIn(entries));
  let next = entries;
  if ("keep" in act) return rail;
  if ("reset" in act) ({ entries: next, off } = unarranged(blocks));
  else if ("takeOff" in act) {
    if (!known.has(act.takeOff)) return rail;
    next = lift(entries, act.takeOff);
    off = [...off, act.takeOff];
  } else if ("back" in act) {
    if (!off.includes(act.back)) return rail;
    next = returned(entries, act.back, act.to);
    off = off.filter((id) => id !== act.back);
  } else if ("dress" in act) {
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
    if (!known.has(place) || (folder && !known.has(folder))) return rail;
    const lifted = entries.find((e) => idOf(e) === place) ?? { block: place };
    const rest = lift(entries, place);
    if (!folder) next = insert(rest, lifted, after, idOf);
    else if ("folder" in lifted) return rail;
    else
      next = rest.map((e) =>
        "folder" in e && e.folder.folder_id === folder
          ? { folder: { ...e.folder, blocks: insert(e.folder.blocks, place, after, String) } }
          : e,
      );
  } else {
    const { group, onto = group } = act;
    if (!known.has(group) || !known.has(onto)) return rail;
    const into = folderOf(entries, onto);
    // Folders go one level deep, so the other block's own folder takes this one too.
    if (into && (onto !== group || into.folder_id === act.folder))
      return perform(rail, { place: group, folder: into.folder_id, after: "last" }, blocks);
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
  const result = { entries: next, off };
  return JSON.stringify(result) === JSON.stringify({ entries, off: rail.off }) ? rail : result;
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

/** Undo taking a block off, on the rail as it was before that. */
export function putBack(entries: Entry[], id: string): Act {
  const { beside, at } = spot(entries, id);
  const folder = folderOf(entries, id);
  const ids = entries.map(idOf);
  const outside = folder ? before(ids, ids.indexOf(folder.folder_id), id) : [];
  return { back: id, to: { folder, after: before(beside, at, id), outside } };
}

/**
 * Bring several blocks back behind everything on the rail, in this order. One that is added
 * meanwhile comes after all of them.
 */
export const broughtBack = (entries: Entry[], ids: string[]): Act[] =>
  ids.map((back, at) => ({
    back,
    to: {
      folder: undefined,
      after: [...ids.slice(0, at).toReversed(), ...entries.map(idOf).toReversed()],
      outside: [],
    },
  }));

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
export type Settled = "settled";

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

export const isArranged = (changed: Layout["changed"], { id }: Arranging) =>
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

/** Whether all that an act needs is there. What is gone needs no removing. */
export function canDo(act: Act, { entries, off }: Places) {
  const there = new Set(idsIn(entries));
  if ("back" in act) return there.has(act.back) || off.includes(act.back);
  const needs =
    "place" in act
      ? [act.place, act.folder]
      : "group" in act
        ? [act.group, act.onto]
        : "dress" in act
          ? [act.dress]
          : "keep" in act
            ? [act.keep]
            : [];
  return needs.every((one) => one === undefined || there.has(one));
}

/** The layout with an act on top, or why there is none. */
export function arranged(
  layout: Arrangement,
  arranging: Arranging,
  made: readonly string[],
  blocks: Installed[],
): Arrangement | Obstacle | Settled {
  const now = fitted(layout, blocks);
  const { act, id } = arranging;
  const isLate = (one: string) => isNews(one, layout, arranging, made);
  if ("keep" in act && blocksIn(layout.entries).includes(act.keep)) return "settled";
  // Off the rail is off, whoever took it off.
  if (("takeOff" in act || "back" in act) && canDo(act, now) && perform(now, act, blocks) === now)
    return "settled";
  // Whoever confirmed a reset wants all of it, whatever another device did. Only one that
  // may have been saved, with another reset since, is not done over what came after.
  const maybeSaved = arranging.layout && !arranging.unsaved;
  if (touched(act, now.entries).some(isLate) && (!("reset" in act) || maybeSaved))
    return "reset" in act ? "settled" : "changed_elsewhere";
  if (!canDo(act, now)) return "target_gone";
  // What was in front of it then and was moved since says nothing about its place now.
  const next =
    "place" in act && act.after !== "last"
      ? { ...act, after: act.after.filter((one) => !isLate(one)) }
      : act;
  const places = perform(now, next, blocks);
  if (places === now && !("keep" in act)) return "settled";
  const { entries, off } = places;
  const ids = new Set(["reset", ...idsIn(entries), ...off]);
  for (const { folder_id } of foldersIn(entries)) ids.add(lookOf(folder_id));
  const changed = { ...layout.changed };
  for (const one of [...touched(act, now.entries), ...touched(act, entries)]) changed[one] = id;
  return {
    entries,
    off,
    changed: Object.fromEntries(Object.entries(changed).filter(([one]) => ids.has(one))),
  };
}

/** The rail as this person sees it: what is saved, with their own unfinished acts on top. */
export function shownLayout(layout: Layout, { acts, made }: Rail, blocks: Installed[]): Places {
  const open = acts.filter((a) => a.state !== "refused");
  const result = open.reduce<Arrangement>((now, one) => {
    const next = isArranged(layout.changed, one) ? now : arranged(now, one, made, blocks);
    return typeof next === "string" ? now : next;
  }, layout);
  return fitted(result, blocks);
}
