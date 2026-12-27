// PROTOTYPE ONLY. Synthetic detail for Inbox items and the small helpers the Inbox shares.
// Nothing here is real.
import {
  AtSign,
  CalendarClock,
  CircleHelp,
  KeyRound,
  ListChecks,
  PencilLine,
  Reply,
  Server,
  ShieldCheck,
  Workflow,
  type LucideIcon,
} from "lucide-react";

import { KNOWN_BLOCKS, PEOPLE, type Block, type InboxItem, type InboxKind } from "../data";
import type { InboxView } from "../nav";

export const KIND: Record<InboxKind, { icon: LucideIcon; label: string }> = {
  approval: { icon: ShieldCheck, label: "Approval" },
  question: { icon: CircleHelp, label: "Question" },
  credentials: { icon: KeyRound, label: "Sign-in" },
  reply: { icon: Reply, label: "Reply" },
  mention: { icon: AtSign, label: "Mention" },
  meeting: { icon: CalendarClock, label: "Meeting" },
  change: { icon: PencilLine, label: "Change" },
  automation: { icon: Workflow, label: "Automation" },
  task: { icon: ListChecks, label: "Tasks" },
  system: { icon: Server, label: "Instance" },
};

/** What an approval sets in motion, in the automation's own words. */
export const APPROVALS: Record<string, { effects: string[]; approve: string }> = {
  "n-approve-followups": {
    approve: "Approve and send",
    effects: [
      "Step 2 of Seed-stage fintech intro goes to 42 people today, spread over two hours.",
      "Anyone who replies in the meantime is taken out before their email is sent.",
      "The rest of the sequence stays as it is.",
    ],
  },
  "a-approve-invoice": {
    approve: "Approve and send",
    effects: [
      "Three January invoices are sent from Xero: Halden Group €4,500, Sable & Stone €3,900 and Wren Partners €3,300.",
      "Each is due in 14 days. Total €11,700.",
    ],
  },
  "n-sim-approval": {
    approve: "Approve and send",
    effects: [
      "The recap is emailed to Ines Castell and Ruben de Wit from your address.",
      "The pilot terms are attached as a PDF.",
    ],
  },
};

/** Sign-in requests: the label of the one button and the line under it. */
export const SIGN_INS: Record<string, { label: string; note: string }> = {
  "n-credentials-linkedin": {
    label: "Sign in to LinkedIn",
    note: "Opens linkedin.com in your browser. Paused steps continue once you are signed in.",
  },
};

export const DAYS = ["Today", "Yesterday", "Earlier this week"] as const;

const SHORT_DAYS: Record<string, string> = {
  Mon: "Monday",
  Tue: "Tuesday",
  Wed: "Wednesday",
  Thu: "Thursday",
  Fri: "Friday",
};

/** "Today 09:02", "Tuesday", "Yesterday". */
export function fullWhen(item: InboxItem): string {
  if (item.when === "Now") return "Just now";
  if (/^\d/.test(item.when)) {
    return item.day === "Earlier this week" ? item.when : `${item.day} ${item.when}`;
  }
  return SHORT_DAYS[item.when] ?? item.when;
}

/** What kind of sender this is, said plainly. */
export function senderKind(item: InboxItem): string {
  if (item.from.type === "automation") return "Automation";
  if (item.from.type === "block") return "Block";
  if (item.from.type === "instance") return item.block === "shell" ? "Instance" : "This workspace";
  return PEOPLE.some((person) => person.name === item.from.name)
    ? "Teammate"
    : "Outside the workspace";
}

/** A block by id, installed or not, so a source can always be named. */
export function knownBlock(blocks: Block[], id: string): Block | undefined {
  return blocks.find((block) => block.id === id) ?? KNOWN_BLOCKS.find((block) => block.id === id);
}

export function sourceName(blocks: Block[], id: string): string {
  if (id === "shell") return "Instance";
  return knownBlock(blocks, id)?.name ?? id;
}

/** Still waiting for the person. */
export function isOpen(item: InboxView): boolean {
  return item.needsYou && !item.resolved;
}

export type InboxFilter = string; // "all" | "unread" | a block id

export type InboxList = {
  needsYou: InboxView[];
  days: { day: string; items: InboxView[] }[];
  /** Everything in reading order: what needs you first, then by day. */
  flat: InboxView[];
};

export function buildList(
  inbox: { needsYou: InboxView[]; rest: InboxView[] },
  filter: InboxFilter,
  kept: string[],
): InboxList {
  const match = (item: InboxView) =>
    filter === "all"
      ? true
      : filter === "unread"
        ? item.unread || kept.includes(item.id)
        : item.block === filter;
  const needsYou = inbox.needsYou.filter(match);
  const rest = inbox.rest.filter(match);
  const days = DAYS.map((day) => ({ day, items: rest.filter((item) => item.day === day) })).filter(
    (group) => group.items.length > 0,
  );
  return { needsYou, days, flat: [...needsYou, ...days.flatMap((group) => group.items)] };
}
