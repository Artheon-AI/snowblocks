// PROTOTYPE ONLY. What the rail and the page list show, apart from how they are drawn:
// the order of blocks and folders (and what a drop does to it), the plain headings a block may
// file its pages under, and what "New" offers.
import { useMemo } from "react";
import { toast } from "sonner";

import type { Block, Section } from "../data";
import { looksOnly, openOverlay, putOnRail, restoreRail, useBlocks, useRailBlocks } from "../nav";
import { store, useProto, type RailEntry } from "../state";
import { useTweak } from "../tweaks";

// ---------------------------------------------------------------- the rail

/** Fit a stored arrangement to the blocks that are on this rail now. New ones come last. */
function reconcile(entries: RailEntry[], blocks: Block[]): RailEntry[] {
  const have = new Set(blocks.map((block) => block.id));
  const seen = new Set<string>();
  const out: RailEntry[] = [];
  for (const entry of entries) {
    if (entry.kind === "block") {
      if (have.has(entry.id) && !seen.has(entry.id)) {
        seen.add(entry.id);
        out.push(entry);
      }
      continue;
    }
    const kept = entry.blocks.filter((id) => have.has(id) && !seen.has(id));
    for (const id of kept) seen.add(id);
    if (kept.length > 0) out.push({ ...entry, blocks: kept });
  }
  for (const block of blocks) {
    if (!seen.has(block.id)) out.push({ kind: "block", id: block.id });
  }
  return out;
}

export function useRail(): {
  key: string;
  entries: RailEntry[];
  /** The rail a new member gets, with this member's personal blocks after it. */
  fresh: RailEntry[];
  /** Whether this rail differs from that one. */
  arranged: boolean;
} {
  const { on, off } = useRailBlocks();
  const blocks = useMemo(() => on.filter((block) => block.id !== "crm"), [on]);
  const all = useBlocks();
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  const key = `${ws}|${scenario}`;
  const stored = useProto((s) => s.railOrder[key]);
  // One list to start with. Folders are the person's own doing.
  const entries = useMemo(
    () =>
      reconcile(
        stored ?? blocks.map((block): RailEntry => ({ kind: "block", id: block.id })),
        blocks,
      ),
    [stored, blocks],
  );
  const fresh = useMemo(
    () =>
      [
        ...all.filter((block) => !block.personal && block.id !== "crm"),
        ...all.filter((block) => block.personal),
      ].map(({ id }): RailEntry => ({ kind: "block", id })),
    [all],
  );
  const arranged = off.length > 0 || JSON.stringify(entries) !== JSON.stringify(fresh);
  return { key, entries, fresh, arranged };
}

export function saveRail(key: string, entries: RailEntry[]): void {
  store.set((s) => ({ railOrder: { ...s.railOrder, [key]: entries } }));
}

/** Bring back a block this member had taken off. Like anything added, it lands at the end. */
export function returnToRail(key: string, entries: RailEntry[], id: string): void {
  saveRail(key, [...entries, { kind: "block", id }]);
  putOnRail(id);
}

/**
 * Back to the rail a new member gets: every workspace block in the order it was added, without
 * folders. Personal blocks stay, at the end.
 */
export function resetRail(key: string, fresh: RailEntry[]): void {
  restoreRail();
  saveRail(key, fresh);
}

export type Drop = { target: string; zone: "before" | "after" | "into" };

/**
 * What the rail looks like after `dragged` (a block id or a folder id) is dropped.
 * Before or after a tile reorders. Onto a block makes a folder of the two; onto a folder adds
 * to it. A block dragged out of a folder leaves it, and an emptied folder disappears.
 */
export function applyDrop(entries: RailEntry[], dragged: string, drop: Drop): RailEntry[] {
  if (dragged === drop.target) return entries;
  const moving = entries.find((entry) => entry.id === dragged && entry.kind === "folder");
  if (moving?.kind === "folder" && moving.blocks.includes(drop.target)) return entries;

  // Lift the dragged thing out.
  const rest: RailEntry[] = [];
  for (const entry of entries) {
    if (entry.id === dragged) continue;
    if (entry.kind === "folder" && entry.blocks.includes(dragged)) {
      const blocks = entry.blocks.filter((id) => id !== dragged);
      if (blocks.length > 0) rest.push({ ...entry, blocks });
      continue;
    }
    rest.push(entry);
  }
  const lifted: RailEntry = moving ?? { kind: "block", id: dragged };

  const top = rest.findIndex((entry) => entry.id === drop.target);
  if (top !== -1) {
    const target = rest[top] as RailEntry;
    if (drop.zone === "into" && lifted.kind === "block") {
      const merged: RailEntry =
        target.kind === "folder"
          ? { ...target, open: true, blocks: [...target.blocks, lifted.id] }
          : {
              kind: "folder",
              id: `f:${target.id}+${lifted.id}`,
              name: "New folder",
              open: true,
              blocks: [target.id, lifted.id],
            };
      return rest.map((entry, index) => (index === top ? merged : entry));
    }
    const at = drop.zone === "before" ? top : top + 1;
    return [...rest.slice(0, at), lifted, ...rest.slice(at)];
  }

  // The target sits inside a folder.
  const home = rest.findIndex(
    (entry) => entry.kind === "folder" && entry.blocks.includes(drop.target),
  );
  if (home === -1) return entries;
  const folder = rest[home] as Extract<RailEntry, { kind: "folder" }>;
  if (lifted.kind === "folder")
    return [...rest.slice(0, home + 1), lifted, ...rest.slice(home + 1)];
  const inside = folder.blocks.indexOf(drop.target) + (drop.zone === "before" ? 0 : 1);
  const blocks = [...folder.blocks.slice(0, inside), lifted.id, ...folder.blocks.slice(inside)];
  return rest.map((entry, index) => (index === home ? { ...folder, blocks } : entry));
}

export function toggleFolder(entries: RailEntry[], id: string): RailEntry[] {
  return entries.map((entry) =>
    entry.kind === "folder" && entry.id === id ? { ...entry, open: !entry.open } : entry,
  );
}

export function ungroup(entries: RailEntry[], id: string): RailEntry[] {
  return entries.flatMap((entry): RailEntry[] =>
    entry.kind === "folder" && entry.id === id
      ? entry.blocks.map((block) => ({ kind: "block", id: block }))
      : [entry],
  );
}

export function closeAllFolders(entries: RailEntry[]): RailEntry[] {
  return entries.map((entry) => (entry.kind === "folder" ? { ...entry, open: false } : entry));
}

/** Folder settings: a name and a colour. */
export function editFolder(
  entries: RailEntry[],
  id: string,
  patch: { name: string; hue: number | undefined },
): RailEntry[] {
  return entries.map((entry) =>
    entry.kind === "folder" && entry.id === id
      ? { ...entry, name: patch.name.trim(), hue: patch.hue }
      : entry,
  );
}

export type Move =
  | { to: "first" }
  | { to: "last" }
  | { to: "up" }
  | { to: "down" }
  /** A folder id, "new" for a folder of its own, or null for no folder. */
  | { to: "folder"; folder: string | null };

/** Where something stands among what is beside it: in its folder, or in the rail. */
export function standing(entries: RailEntry[], id: string): { at: number; of: number } {
  const home = entries.find((entry) => entry.kind === "folder" && entry.blocks.includes(id));
  const row = home?.kind === "folder" ? home.blocks : entries.map((entry) => entry.id);
  return { at: row.indexOf(id) + 1, of: row.length };
}

const step = <T>(row: T[], from: number, by: number): T[] => {
  const moved = row[from];
  if (moved === undefined || from + by < 0 || from + by >= row.length) return row;
  return row.toSpliced(from, 1).toSpliced(from + by, 0, moved);
};

/**
 * Right-click "Move to": the same moves as dragging, for people who do not drag.
 * Inside a folder, first and last mean first and last in that folder.
 */
export function moveTo(entries: RailEntry[], id: string, move: Move): RailEntry[] {
  const home = entries.find((entry) => entry.kind === "folder" && entry.blocks.includes(id));
  if (move.to === "up" || move.to === "down") {
    const by = move.to === "up" ? -1 : 1;
    if (home?.kind !== "folder") {
      return step(
        entries,
        entries.findIndex((entry) => entry.id === id),
        by,
      );
    }
    const blocks = step(home.blocks, home.blocks.indexOf(id), by);
    return entries.map((entry) => (entry.id === home.id ? { ...home, blocks } : entry));
  }
  if (home?.kind === "folder" && move.to !== "folder") {
    const others = home.blocks.filter((block) => block !== id);
    const blocks = move.to === "first" ? [id, ...others] : [...others, id];
    return entries.map((entry) => (entry.id === home.id ? { ...home, blocks } : entry));
  }
  const lifted = entries.find((entry) => entry.id === id) ?? { kind: "block" as const, id };
  const rest: RailEntry[] = [];
  let leftAt = -1;
  for (const entry of entries) {
    if (entry.id === id) continue;
    if (entry.kind === "folder" && entry.blocks.includes(id)) {
      const blocks = entry.blocks.filter((block) => block !== id);
      if (blocks.length > 0) rest.push({ ...entry, blocks });
      // Leaving a folder puts the block right after it.
      leftAt = rest.length;
      continue;
    }
    rest.push(entry);
  }
  if (move.to === "first") return [lifted, ...rest];
  if (move.to === "last") return [...rest, lifted];
  if (lifted.kind === "folder") return entries;
  if (move.folder === null) {
    if (leftAt === -1) return entries;
    return [...rest.slice(0, leftAt), lifted, ...rest.slice(leftAt)];
  }
  if (move.folder === "new") {
    const at = entries.findIndex((entry) => entry.id === id);
    const fresh: RailEntry = {
      kind: "folder",
      id: `f:${id}:${String(entries.length)}`,
      name: "New folder",
      open: true,
      blocks: [id],
    };
    const index = leftAt !== -1 ? leftAt : Math.max(0, Math.min(at, rest.length));
    return [...rest.slice(0, index), fresh, ...rest.slice(index)];
  }
  return rest.map((entry) =>
    entry.kind === "folder" && entry.id === move.folder
      ? { ...entry, blocks: [...entry.blocks, id] }
      : entry,
  );
}

// ---------------------------------------------------------------- pages of a block

export type PageGroup = { name: string | null; pages: Section[] };

/**
 * A block's pages in the order it declares them, one under another. A block may file some under
 * a plain heading (`under`); pages without one come first, with no heading.
 */
export function pageGroups(block: Block): PageGroup[] {
  const groups: PageGroup[] = [];
  for (const section of block.sections) {
    const name = section.under ?? null;
    const group = groups.find((entry) => entry.name === name);
    if (group) group.pages.push(section);
    else groups.push({ name, pages: [section] });
  }
  return groups;
}

/** What "New" in a block's header offers. */
const CREATES: Record<string, string[]> = {
  leads: ["Lead", "List", "Import"],
  outreach: ["Sequence", "Template"],
  crm: ["Company", "Contact", "Deal", "Task", "Note", "List", "Import"],
  booking: ["Meeting", "Meeting type"],
  content: ["Draft"],
  advertising: ["Campaign"],
  knowledge: ["Guide", "Decision"],
  projects: ["Project", "Task"],
  automations: ["Automation"],
};

/** Keys that start one in the CRM, wherever in it somebody is. */
export const CREATE_KEYS: Record<string, string> = { Task: "T", Note: "C" };

export function createsOf(block: string): string[] {
  return looksOnly() ? [] : (CREATES[block] ?? []);
}

/** Start one. The CRM has its windows, and the other blocks stop here. */
export function create(block: string, thing: string): void {
  if (block === "crm")
    return openOverlay(thing === "Import" ? "crm/import" : `crm/new-${thing.toLowerCase()}`);
  toast(`New ${thing.toLowerCase()}`, {
    description: "The prototype stops here. The form belongs to the block.",
    id: "new",
  });
}
