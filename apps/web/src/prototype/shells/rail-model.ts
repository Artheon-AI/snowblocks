// PROTOTYPE ONLY. What the rail and the page list show, apart from how they are drawn:
// the order of blocks and folders (and what a drop does to it), the categories a block's pages
// fall into, and the saved views that hang under a page.
import { useMemo } from "react";

import type { Block, Section } from "../data";
import { groupBlocks, useBlocks } from "../nav";
import { store, useProto, type RailEntry } from "../state";
import { useTweak } from "../tweaks";

// ---------------------------------------------------------------- the rail

export type Grouping = "flat" | "dividers" | "folders";

function seed(blocks: Block[], grouping: Grouping): RailEntry[] {
  if (grouping !== "folders") return blocks.map((block) => ({ kind: "block", id: block.id }));
  return groupBlocks(blocks).flatMap(({ group, blocks: members }, index): RailEntry[] =>
    members.length < 2
      ? members.map((block) => ({ kind: "block", id: block.id }))
      : [
          {
            kind: "folder",
            id: `f:${group}`,
            name: group,
            open: index === 0,
            blocks: members.map((block) => block.id),
          },
        ],
  );
}

/** Fit a stored arrangement to the blocks the workspace has now. */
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

export function useRail(): { key: string; entries: RailEntry[]; grouping: Grouping } {
  const blocks = useBlocks();
  const raw = useTweak("rail-groups");
  const grouping: Grouping = raw === "dividers" || raw === "folders" ? raw : "flat";
  const ws = useProto((s) => s.ws);
  const scenario = useTweak("scenario");
  const key = `${ws}|${grouping}|${scenario}`;
  const stored = useProto((s) => s.railOrder[key]);
  const entries = useMemo(
    () => reconcile(stored ?? seed(blocks, grouping), blocks),
    [stored, blocks, grouping],
  );
  return { key, entries, grouping };
}

export function saveRail(key: string, entries: RailEntry[]): void {
  store.set((s) => ({ railOrder: { ...s.railOrder, [key]: entries } }));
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

/** Folder Settings: a name and a colour, both optional in Discord. */
export function editFolder(
  entries: RailEntry[],
  id: string,
  patch: { name: string; hue: number | undefined },
): RailEntry[] {
  return entries.map((entry) =>
    entry.kind === "folder" && entry.id === id
      ? { ...entry, name: patch.name.trim() || "Folder", hue: patch.hue }
      : entry,
  );
}

export type Move =
  | { to: "first" }
  | { to: "last" }
  /** A folder id, "new" for a folder of its own, or null for no folder. */
  | { to: "folder"; folder: string | null };

/**
 * Discord's right-click "Move to": the same moves as dragging, for people who do not drag.
 * Inside a folder, first and last mean first and last in that folder.
 */
export function moveTo(entries: RailEntry[], id: string, move: Move): RailEntry[] {
  const home = entries.find((entry) => entry.kind === "folder" && entry.blocks.includes(id));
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
      // Leaving a folder puts the block right after it, as Discord does.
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

/** Discord groups channels into categories. These are the same idea for a block's pages. */
const CATEGORIES: Record<string, { name: string; pages: string[] }[]> = {
  leads: [
    { name: "Find", pages: ["prospects", "lists"] },
    { name: "Sources", pages: ["research", "imports"] },
  ],
  outreach: [
    { name: "Conversations", pages: ["sequences", "replies", "calls"] },
    { name: "Library", pages: ["templates"] },
  ],
  crm: [
    { name: "Records", pages: ["companies", "people", "deals"] },
    { name: "Work", pages: ["tasks"] },
  ],
  booking: [
    { name: "Schedule", pages: ["calendar"] },
    { name: "Setup", pages: ["types", "availability"] },
  ],
  content: [
    { name: "Plan", pages: ["calendar", "drafts"] },
    { name: "Out", pages: ["published", "results"] },
  ],
  advertising: [
    { name: "Run", pages: ["campaigns", "budgets"] },
    { name: "Learn", pages: ["results"] },
  ],
  knowledge: [
    { name: "Library", pages: ["guides", "sources"] },
    { name: "Team", pages: ["decisions"] },
  ],
  projects: [
    { name: "Work", pages: ["active", "mine"] },
    { name: "Plan", pages: ["roadmap"] },
  ],
  automations: [
    { name: "Build", pages: ["all"] },
    { name: "Watch", pages: ["runs", "approvals"] },
  ],
};

export type PageGroup = { name: string | null; pages: Section[] };

export function pageGroups(block: Block, categories: boolean): PageGroup[] {
  const plan = categories ? CATEGORIES[block.id] : undefined;
  if (!plan) return [{ name: null, pages: block.sections }];
  const placed = new Set<string>();
  const groups: PageGroup[] = plan
    .map((category) => {
      const pages = category.pages.flatMap((id) => {
        const section = block.sections.find((entry) => entry.id === id);
        if (section) placed.add(id);
        return section ? [section] : [];
      });
      return { name: category.name, pages };
    })
    .filter((group) => group.pages.length > 0);
  const loose = block.sections.filter((section) => !placed.has(section.id));
  return loose.length > 0 ? [...groups, { name: "More", pages: loose }] : groups;
}

/** Saved views of a page, keyed "block/page". Attio calls them lists, HighLevel smart lists. */
const VIEWS: Record<string, string[]> = {
  "leads/prospects": ["To review", "Warehouse operators, Nordics", "Replied, not qualified"],
  "outreach/sequences": ["Running", "Paused by me"],
  "outreach/replies": ["Interested"],
  "crm/companies": ["Customers", "Pilots this quarter", "No contact in 30 days"],
  "crm/people": ["Champions"],
  "crm/deals": ["Closing this month", "Stuck in negotiation"],
  "crm/tasks": ["Due this week"],
  "content/drafts": ["Mine"],
  "knowledge/decisions": ["Waiting on me"],
  "projects/active": ["At risk"],
  "automations/runs": ["Failed this week"],
};

export function viewsOf(block: string, page: string): string[] {
  return VIEWS[`${block}/${page}`] ?? [];
}

/** What "New" in a block's header offers. */
const CREATES: Record<string, string[]> = {
  leads: ["Prospect", "List", "Import"],
  outreach: ["Sequence", "Template"],
  crm: ["Company", "Person", "Deal", "Task"],
  booking: ["Meeting", "Meeting type"],
  content: ["Draft"],
  advertising: ["Campaign"],
  knowledge: ["Guide", "Decision"],
  projects: ["Project", "Task"],
  automations: ["Automation"],
};

export function createsOf(block: string): string[] {
  return CREATES[block] ?? [];
}
