// PROTOTYPE ONLY. The one place that reads what somebody typed in one line: "Send proposal to
// Halden, Friday" is a task with a title, a day and a record. The line that adds a task, a deal's
// next step and the quick window all read it here. Days themselves are read in dates.ts.
import { dayLabel, readDate } from "./dates";
import { openDeals } from "./derive";
import { recordsOf, stageOf, type Data, type Kind, type Rec, type Ref } from "./model";

export type Line = { title: string; due?: string };

const TIME = /\s*(?:\bat\s+)?\b(\d{1,2}[:.]\d{2}|\d{1,2}\s?(?:am|pm))\b\s*$/i;
const tidy = (text: string) =>
  text
    .replace(/\s+/g, " ")
    .replace(/\s+([,;:])/g, "$1")
    .replace(/[,;:\s]+$/, "")
    .replace(/\s(on|by|due|until)$/i, "")
    .replace(/^[,;:\s]+/, "")
    .replace(/[,\s]+$/, "")
    .trim();

/** The title and the day of one line. The day may stand at the end, first, or after "on" or "by". */
export function readLine(line: string): Line {
  const text = line.trim();
  // "tomorrow at 10:30" keeps its time in the title, because a task is due on a day.
  const time = TIME.exec(text);
  const said = time ? text.slice(0, time.index) : text;
  const after = time ? ` at ${time[1] ?? ""}` : "";
  const words = said.split(/\s+/);
  const found = (from: number, to: number): Line | undefined => {
    const due = readDate(words.slice(from, to).join(" ").replace(/[:,]$/, ""));
    if (!due) return undefined;
    const title = tidy([...words.slice(0, from), ...words.slice(to)].join(" "));
    return title
      ? { title: `${title.charAt(0).toUpperCase()}${title.slice(1)}${after}`, due }
      : undefined;
  };
  // The longest ending that reads as a day wins, so "in 3 days" is not taken for "days".
  for (let from = Math.max(1, words.length - 4); from < words.length; from += 1) {
    const end = found(from, words.length);
    if (end) return end;
  }
  // "Friday: call Ines" and "Call Ines on Friday about the terms".
  for (let to = Math.min(3, words.length - 1); to > 0; to -= 1)
    if (/[:,]$/.test(words[to - 1] ?? "") || /^(today|tomorrow)$/i.test(words[0] ?? "")) {
      const start = found(0, to);
      if (start) return start;
    }
  for (let from = 1; from < words.length - 1; from += 1)
    if (/^(on|by|until)$/i.test(words[from] ?? ""))
      for (let to = Math.min(words.length, from + 4); to > from + 1; to -= 1) {
        const middle = found(from, to);
        if (middle) return middle;
      }
  return { title: text };
}

/** The line that reads as this task again, for changing it where it stands. */
export const lineOf = (title: string, due?: string): string =>
  due ? `${title}, ${dayLabel(due)}` : title;

const plain = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
const wordsOf = (text: string) =>
  plain(text)
    .split(/[^a-z0-9&]+/)
    .filter(Boolean);
/** Words that start a company's name and a sentence too. */
const COMMON = new Set([
  "the",
  "and",
  "new",
  "north",
  "south",
  "first",
  "next",
  "team",
  "call",
  "send",
]);
const RANK: Record<Kind, number> = { company: 0, deal: 1, person: 2 };

/**
 * The records a line names, the likeliest first. More words of a name beat fewer, and a company
 * that somebody works on beats one that nobody does. Only names written with a capital count.
 */
export function namedIn(data: Data, line: string): Ref[] {
  const typed = line.split(/[^\p{L}\p{N}&]+/u).filter(Boolean);
  const big = new Set(typed.filter((word) => /^\p{Lu}/u.test(word)).map(plain));
  const all = new Set(typed.map(plain));
  const score = (rec: Rec): number => {
    const name = wordsOf(rec.name);
    const [first = ""] = name;
    if (first.length < 3 || COMMON.has(first) || !big.has(first)) {
      // Somebody is also called by their last name.
      const last = name.at(-1) ?? "";
      return rec.kind === "person" && last.length > 3 && big.has(last) ? 1 : 0;
    }
    return name.filter((word) => all.has(word)).length;
  };
  const worked = (rec: Rec) =>
    rec.kind === "deal"
      ? stageOf(data, rec.values.stage)?.end
        ? 0
        : 1
      : openDeals(data, rec.ref).length > 0
        ? 2
        : 0;
  return (["company", "deal", "person"] as const)
    .flatMap((kind) => recordsOf(data, kind))
    .map((rec) => ({ rec, hits: score(rec) }))
    .filter(({ hits }) => hits > 0)
    .sort(
      (a, b) =>
        b.hits - a.hits ||
        worked(b.rec) - worked(a.rec) ||
        RANK[a.rec.kind] - RANK[b.rec.kind] ||
        a.rec.name.localeCompare(b.rec.name),
    )
    .slice(0, 6)
    .map(({ rec }) => rec.ref);
}
