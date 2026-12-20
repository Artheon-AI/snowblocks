// PROTOTYPE ONLY. What a live tile says: the one thing that matters in a block right now.
// Synthetic. Where the shared data carries the figure (a block's unread count, a page's count,
// the Inbox) it is read from there, so answering something in the Inbox changes the tile. The
// rest is written down here and matches what the block's own screen shows.
import type { Block, InboxItem, InboxKind } from "../data";

/** "quiet" is information. The other two ask for the person and are drawn louder. */
export type Tone = "quiet" | "needs-you" | "problem";

export type Signal = {
  /** The figure, drawn in tabular numerals. Absent when the tile states something in words. */
  value?: number;
  /** Two or three words after the figure, or the whole status when there is no figure. */
  words: string;
  /** The same thing as one short sentence, for wide tiles, tooltips and screen readers. */
  sentence: string;
  tone: Tone;
  /** Change since last week, for the "With a trend" option. */
  delta?: number;
};

type Figure = Omit<Signal, "tone"> & { tone?: Tone };

/** Figures the shared data does not carry, by workspace and block. */
const FIGURES: Record<string, Record<string, Figure>> = {
  labs: {
    // CRM, Tasks: two of the open tasks are due today.
    crm: { value: 2, words: "due today", sentence: "2 tasks due today" },
    // Booking, Calendar: three meetings on Wednesday 16 December.
    booking: { value: 3, words: "today", sentence: "3 meetings today, next at 14:30" },
    // Content, Calendar: "3 scheduled this week".
    content: { value: 3, words: "scheduled", sentence: "3 pieces scheduled this week", delta: 1 },
    // Projects, My work: two open tasks under Today.
    projects: { value: 2, words: "due today", sentence: "2 of your tasks due today" },
    // Automations: Inbound form triage. Shows once nothing is waiting for an answer.
    automations: {
      value: 1,
      words: "failed",
      sentence: "Inbound form triage failed",
      tone: "problem",
    },
    // Renewal radar: Fjordline renews in 24 days with a health score of 38.
    "renewal-radar": { value: 1, words: "at risk", sentence: "1 renewal at risk, in 24 days" },
    // External apps say something only when their connection supplies data.
    linear: { value: 4, words: "assigned", sentence: "4 issues assigned to you", delta: -2 },
    attio: { value: 2, words: "due today", sentence: "2 tasks due today" },
  },
  advisory: {
    booking: { value: 1, words: "today", sentence: "1 meeting today" },
  },
};

/** One thing waiting for the person, by the kind of Inbox item. */
const WAITING: Partial<Record<InboxKind, Pick<Signal, "value" | "words">>> = {
  approval: { value: 1, words: "approval" },
  question: { value: 1, words: "question" },
  credentials: { words: "Sign in again" },
  connection: { words: "Reconnect" },
};

const count = (n: number, one: string, many: string) => `${String(n)} ${n === 1 ? one : many}`;

/** Figures a block's own data carries. */
function own(block: Block): Figure | null {
  if (block.id === "outreach") {
    const replies = block.sections.find((section) => section.id === "replies")?.count;
    if (replies) {
      return {
        value: replies,
        words: replies === 1 ? "reply" : "replies",
        sentence: `${count(replies, "reply", "replies")} to answer`,
        delta: 1,
      };
    }
  }
  if (block.id === "leads" && block.unread) {
    return {
      value: block.unread,
      words: "new",
      sentence: `${count(block.unread, "new prospect", "new prospects")} this week`,
      delta: 4,
    };
  }
  return null;
}

/**
 * What one tile says, or null when the block has nothing to report. In order: a broken
 * connection, what waits for the person in the Inbox, then the block's own figure.
 */
export function signalFor(
  block: Block,
  ws: string,
  inbox: { needsYou: InboxItem[]; items: InboxItem[] },
): Signal | null {
  if (block.external?.status === "expired") {
    return { words: "Expired", sentence: "The connection expired", tone: "problem" };
  }
  if (block.external?.status === "not-connected") {
    return { words: "Not connected", sentence: "Not connected yet", tone: "quiet" };
  }

  const waiting = inbox.needsYou.filter((item) => item.block === block.id);
  const [first] = waiting;
  if (first && waiting.length === 1) {
    const short = WAITING[first.kind] ?? { value: 1, words: "waiting" };
    return { ...short, sentence: first.title, tone: "needs-you" };
  }
  if (waiting.length > 1) {
    return {
      value: waiting.length,
      words: "waiting",
      sentence: `${String(waiting.length)} waiting for you`,
      tone: "needs-you",
    };
  }

  const figure = FIGURES[ws]?.[block.id] ?? own(block);
  if (figure) return { ...figure, tone: figure.tone ?? "quiet" };

  const mentions = inbox.items.filter(
    (item) => item.block === block.id && item.kind === "mention" && item.unread,
  );
  const [mention] = mentions;
  if (mention) {
    return {
      value: mentions.length,
      words: mentions.length === 1 ? "mention" : "mentions",
      sentence:
        mentions.length === 1 ? mention.title : `${String(mentions.length)} mentions of you`,
      tone: "quiet",
    };
  }
  return null;
}
