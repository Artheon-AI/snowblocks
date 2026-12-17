// PROTOTYPE ONLY. The list behind the "Queue first" shell: the Inbox, today's agenda and
// interrupted work as one queue, in the order the "queue-order" tweak asks for.
import { useMemo, useSyncExternalStore } from "react";

import { findRecord, TODAY, type Block, type InboxKind, type ResumeItem } from "../data";
import { parseAt, useBlocks, useInbox, useResume, type InboxView } from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";

type RowBase = {
  key: string;
  title: string;
  /** The quiet second line. */
  detail: string;
  when: string;
  /** Minutes before the synthetic "now". Negative means later today. */
  age: number;
  /** The block the row comes from. Undefined for the shell's own notices. */
  block: Block | undefined;
  /** The record the row is about, as "type:id". */
  record: string | undefined;
};

export type QueueRow =
  | (RowBase & { source: "inbox"; item: InboxView })
  | (RowBase & { source: "agenda" })
  | (RowBase & { source: "resume"; item: ResumeItem });

export type QueueGroup = {
  id: string;
  label: string;
  /** Set when the group stands for a block ("Grouped by block"). */
  block?: Block;
  rows: QueueRow[];
};

export const KIND_NAME: Record<InboxKind, string> = {
  approval: "Approval",
  question: "Question",
  credentials: "Sign-in",
  connection: "Connection",
  reply: "Reply",
  mention: "Mention",
  meeting: "Meeting",
  change: "Change",
  automation: "Automation run",
  system: "Notice",
};

export function waitsForYou(row: QueueRow): boolean {
  return row.source === "inbox" && row.item.needsYou && !row.item.resolved;
}

export function isUnread(row: QueueRow): boolean {
  return row.source === "inbox" && row.item.unread;
}

// ---------------------------------------------------------------- time

/** The synthetic day stands still a little after the newest Inbox item. */
const NOW = 10 * 60 + 34;
const DAY = 24 * 60;

function ageOf(when: string, day?: string): number {
  const clock = /^(\d{1,2}):(\d{2})$/.exec(when);
  if (clock) {
    const days = day === "Yesterday" ? 1 : day === "Earlier this week" ? 2 : 0;
    return NOW - (Number(clock[1]) * 60 + Number(clock[2])) + days * DAY;
  }
  const ago = /^(\d+) (min|hours?|days?) ago$/.exec(when);
  if (ago) {
    const unit = ago[2]?.startsWith("min") ? 1 : ago[2]?.startsWith("hour") ? 60 : DAY;
    return Number(ago[1]) * unit;
  }
  if (when === "Now") return 0;
  if (when === "Yesterday") return DAY;
  if (when === "Tue") return 2 * DAY;
  if (when === "Mon") return 3 * DAY;
  return 4 * DAY;
}

function dayOf(age: number): string {
  if (age < 0) return "Later today";
  if (age <= NOW) return "Today";
  if (age <= NOW + DAY) return "Yesterday";
  return "Earlier this week";
}

// ---------------------------------------------------------------- done

// Clearing a row is this shell's own idea, so it lives here and not in the shared store.
const cleared = new Set<string>();
const listeners = new Set<() => void>();
/** What React reads: a new set after every change, so a memo can depend on it. */
let clearedNow: ReadonlySet<string> = new Set();

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function changed(): void {
  clearedNow = new Set(cleared);
  for (const listener of listeners) listener();
}

/** Take a row out of the queue ("Done"). The Inbox page still lists the item. */
export function clearRow(ws: string, key: string): void {
  cleared.add(`${ws}|${key}`);
  changed();
}

export function restoreRows(ws: string): void {
  for (const entry of cleared) if (entry.startsWith(`${ws}|`)) cleared.delete(entry);
  changed();
}

// ---------------------------------------------------------------- the queue

const SECTIONS = [
  { id: "needs", label: "Needs you" },
  { id: "today", label: "Today" },
  { id: "resume", label: "Pick up where you left off" },
  { id: "updates", label: "Updates" },
] as const;

function sectionOf(row: QueueRow): (typeof SECTIONS)[number]["id"] {
  if (waitsForYou(row)) return "needs";
  if (row.source === "agenda") return "today";
  if (row.source === "resume") return "resume";
  return "updates";
}

function inboxDetail(item: InboxView): string {
  if (item.resolved) return item.resolved;
  return item.from.type === "person" || item.title.includes(item.from.name)
    ? item.summary
    : `${item.from.name}. ${item.summary}`;
}

export type Queue = {
  /** Rows in the order they are drawn, for J and K. */
  rows: QueueRow[];
  groups: QueueGroup[];
  needs: number;
  unread: number;
  /** Rows the person has cleared in this workspace. */
  cleared: number;
};

export function useQueue(): Queue {
  const ws = useProto((s) => s.ws);
  const order = useTweak("queue-order");
  const blocks = useBlocks();
  const { needsYou, rest } = useInbox();
  const resume = useResume();
  const gone = useSyncExternalStore(subscribe, () => clearedNow);

  return useMemo(() => {
    const blockOf = (id: string) => blocks.find((block) => block.id === id);
    const inboxRow = (item: InboxView): QueueRow => ({
      key: `inbox:${item.id}`,
      source: "inbox",
      item,
      title: item.title,
      detail: inboxDetail(item),
      when: item.when,
      age: ageOf(item.when, item.day),
      block: blockOf(item.block),
      record: item.record,
    });

    const agenda: QueueRow[] =
      ws === "labs"
        ? TODAY.flatMap((entry) => {
            const block = blocks.find((candidate) => candidate.name === entry.where);
            if (!block) return [];
            const record = entry.record ? findRecord(ws, entry.record) : undefined;
            return [
              {
                key: `agenda:${entry.time}`,
                source: "agenda" as const,
                title: entry.title,
                detail: record
                  ? `${block.name}, ${record.title === entry.title ? record.subtitle : record.title}`
                  : block.name,
                when: entry.time,
                age: ageOf(entry.time),
                block,
                record: record?.ref,
              },
            ];
          })
        : [];

    const resumed: QueueRow[] = resume.map((item) => {
      const place = parseAt(item.at);
      return {
        key: `resume:${item.at}:${item.peek ?? ""}`,
        source: "resume",
        item,
        title: item.title,
        detail: `${item.note}. ${item.where}`,
        when: item.when,
        age: ageOf(item.when),
        block: place.kind === "block" ? blockOf(place.block) : undefined,
        record: item.peek,
      };
    });

    const updates = rest.map(inboxRow);
    const everything = [
      ...needsYou.map(inboxRow),
      ...agenda,
      ...resumed,
      ...updates.filter(isUnread),
      ...updates.filter((row) => !isUnread(row)),
    ];
    const all = everything.filter((row) => !gone.has(`${ws}|${row.key}`));

    let groups: QueueGroup[];
    if (order === "block") {
      groups = blocks.map((block) => ({
        id: block.id,
        label: block.name,
        block,
        rows: all.filter((row) => row.block?.id === block.id),
      }));
      groups.push({
        id: "shell",
        label: "Snowblocks",
        rows: all.filter((row) => row.block === undefined),
      });
    } else if (order === "time") {
      const later = all.filter((row) => row.age < 0).sort((a, b) => b.age - a.age);
      const past = all.filter((row) => row.age >= 0).sort((a, b) => a.age - b.age);
      groups = ["Later today", "Today", "Yesterday", "Earlier this week"].map((label) => ({
        id: label,
        label,
        rows: [...later, ...past].filter((row) => dayOf(row.age) === label),
      }));
    } else {
      groups = SECTIONS.map((section) => ({
        id: section.id,
        label: section.label,
        rows: all.filter((row) => sectionOf(row) === section.id),
      }));
    }
    groups = groups.filter((group) => group.rows.length > 0);

    return {
      rows: groups.flatMap((group) => group.rows),
      groups,
      needs: all.filter(waitsForYou).length,
      unread: all.filter(isUnread).length,
      cleared: everything.length - all.length,
    };
  }, [ws, order, blocks, needsYou, rest, resume, gone]);
}
