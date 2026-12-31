import { dayLabel, readDay, shortDay, type Day } from "@/lib/days";
import { fold } from "@/lib/fold";
import type { RecordKind } from "@/lib/place";

/**
 * One line that somebody types for a task: "Send proposal to Halden, Friday" has a title, a day and
 * a record. Every place where a line is typed reads it here. What is not understood stays in the
 * title: a day that nobody meant, or a title that lost a word, is worse than a day to choose by hand.
 */
export type Said = { title: string; day?: Day | undefined };
export type Read = Said & {
  /** The words beside the day as they were typed. In these stands the name of a record. */
  rest: string;
};

type Word = { from: number; to: number; text: string };
const wordsOf = (text: string): Word[] =>
  Array.from(text.matchAll(/\S+/g), ({ 0: word, index }) => ({
    ...{ from: index, to: index + word.length },
    text: word,
  }));

const joined = (words: Word[]) => words.map(({ text }) => text).join(" ");

/** Said before a day, and left out of the title with it. */
const leads = /^(?:by|on|due|until)$/i;
/** After one of these the day belongs to the sentence too, such as in "slides for Friday". */
const leans =
  /^(?:about|after|around|at|before|between|each|every|for|from|of|than|the|till|to|with)$/i;
/** After one of these it is another day, or none, such as in "since Friday" or "last Friday". */
const denies = /^(?:a|an|and|last|next|not|or|other|past|since|that|this)$/i;
/** What stands between two days. */
const joins = /^(?:and|or|to|till|until|&|[-–—])$/i;
/** Short names of weekdays that are words and names too, or a beginning that nobody means so. */
const isUnclear = (said: string) =>
  /^[a-z]+$/i.test(said) &&
  !/^(?:today|tomorrow|tmr|yesterday|mon|tues?|weds|thu(?:rs?)?|fri|\w+day)$/i.test(said);
/** It is as likely a version, a time or a part of something. */
const isNumber = (said: string) => /^(?:\d+\.\d+|1\/[234]|2\/3|3\/4|24\/7)$/.test(said);
/** Days with a name of their own. */
const isNamed = (word: string | undefined, said: string) =>
  /^(?:Black|Good|Cyber|Easter)$/.test(word ?? "") && /^\w+day$/i.test(said);

/** "at 10:30" at the end. A task is due on a day, so its title keeps the time. */
const time =
  /(?:\s+(at|by|before|after|around|until))?\s+((?:[01]?\d|2[0-3])[:.][0-5]\d|\d{1,2}\s?[ap]m)[.!]?$/i;

/** No day has more words: "the end of the month". */
const MOST = 5;

type Look = {
  now: Day;
  /** Whether somebody typed one of these words just now, for a line that was there before. */
  isNew: (words: Word[]) => boolean;
};
type Found = {
  day: Day;
  /** From where to where it stands, with the words that lead to it. */
  from: number;
  to: number;
  /** It belongs to the sentence, so its words stay in the title. */
  stays?: boolean;
};

/** Whether a day ends here, before the word at this place. */
const endsInDay = (words: Word[], at: number, now: Day) =>
  words
    .slice(Math.max(0, at - MOST), at)
    .some((_, from, some) => !!readDay(joined(some.slice(from)).replace(/[,;:]$/, ""), now));

/** The day that these words name and nothing else, with what leads to it in the words before. */
function dayOf(words: Word[], from: number, to: number, { now, isNew }: Look) {
  const said = joined(words.slice(from, to)).replace(/[,;:]$/, "");
  if (leads.test(words[from]!.text)) return undefined;
  const day = readDay(said, now);
  if (!day) return undefined;
  let first = from;
  while (first > 0 && leads.test(words[first - 1]!.text)) first -= 1;
  if (!isNew(words.slice(first, to))) return undefined;
  const before = words[first - 1]?.text ?? "";
  if (denies.test(before) || isNamed(before, said)) return undefined;
  // "Monday - Friday" and "from Monday until Friday" are no single day.
  for (const at of [first - 1, first])
    if (at < from && joins.test(words[at]?.text ?? "") && endsInDay(words, at, now))
      return undefined;
  const lead = first < from ? words[from - 1]!.text.toLowerCase() : undefined;
  const leaning = leans.test(before);
  return { day, said, first, lead, leaning, isApart: /[,;:]$/.test(before) };
}

/** Whether another day follows, as in "on Monday and Tuesday". */
function goesOn(words: Word[], at: number, now: Day) {
  if (!/^(?:and|or|to|till|until|&|-|–)$/i.test(words[at]?.text ?? "")) return false;
  const next = words.slice(at + 1, at + 1 + MOST).map(({ text }) => text.replace(/[,;:]$/, ""));
  return next.some((_, last) => !!readDay(next.slice(0, last + 1).join(" "), now));
}

/** "Call Ines, Friday" */
function atEnd(text: string, look: Look): Found | undefined {
  const words = wordsOf(text);
  for (let from = Math.max(0, words.length - MOST); from < words.length; from += 1) {
    const found = dayOf(words, from, words.length, look);
    // The longest one counts, so "Tuesday next week" is not taken for "next week".
    if (!found) continue;
    const { day, said, first, lead, leaning, isApart } = found;
    const isClear = isUnclear(said)
      ? isApart || !!lead
      : !isNumber(said) || isApart || (!!lead && lead !== "by");
    // "Every Friday" is a day alone.
    const isSaid = words.slice(0, first).some((word) => !leans.test(word.text));
    return isClear && isSaid
      ? { day, from: words[first]!.from, to: text.length, stays: leaning }
      : undefined;
  }
  return undefined;
}

/** "Friday: call Ines" and "Tomorrow call Ines" */
function atStart(text: string, look: Look): Found | undefined {
  const words = wordsOf(text);
  for (let to = Math.min(MOST + 1, words.length - 1); to > 0; to -= 1) {
    const last = words[to - 1]!;
    const isBare = to === 1 && /^(?:today|tomorrow|tmr)$/i.test(last.text);
    if (!isBare && !/[:,]$/.test(last.text)) continue;
    // "Tomorrow is the deadline" is a sentence about it.
    if (isBare && /^(?:is|was|will)$/i.test(words[1]!.text)) continue;
    const from = leads.test(words[0]!.text) && to > 1 ? 1 : 0;
    const found = dayOf(words, from, to, look);
    if (!found || found.leaning || isNumber(found.said)) continue;
    if (isUnclear(found.said) && !last.text.endsWith(":")) continue;
    if (!goesOn(words, to, look.now)) return { day: found.day, from: 0, to: last.to };
  }
  return undefined;
}

/** "Call Ines on Friday about the terms" */
function inside(text: string, look: Look): Found | undefined {
  const words = wordsOf(text);
  for (let from = 2; from < words.length - 1; from += 1) {
    if (!/^(?:on|by|until)$/i.test(words[from - 1]!.text)) continue;
    for (let to = Math.min(words.length - 1, from + MOST); to > from; to -= 1) {
      const found = dayOf(words, from, to, look);
      if (!found?.first || found.leaning || isUnclear(found.said) || isNumber(found.said)) continue;
      if (goesOn(words, to, look.now)) break;
      const last = words[to - 1]!;
      const end = /[,;:]$/.test(last.text) ? last.to - 1 : last.to;
      return { day: found.day, from: words[found.first]!.from, to: end };
    }
  }
  return undefined;
}

/** What stood between the title and its day. */
const withoutEnd = (text: string) => text.replace(/(?:\s*,[\s,]*|\s*[;:]\s*|\s[-–—]\s*|\s+)$/, "");
const withoutStart = (text: string) => text.replace(/^(?:[\s,;:]|[-–—](?=\s))+/, "");

const firstWord = (text: string) => /^\S*/.exec(text)![0];
/** A sentence begins with a capital. "iPhone" and an address are written as somebody wants them. */
function begun(title: string, was?: string) {
  const word = firstWord(title);
  if (word === (was && firstWord(was)) || !/^\p{Ll}[\p{Ll}\p{M}'’-]*[,;:.!?]?$/u.test(word))
    return title;
  const [letter = ""] = title;
  const large = letter.toUpperCase();
  // "ß" would become two letters.
  return Array.from(large).length === 1 ? large + title.slice(letter.length) : title;
}

function look(line: string, at: Look, was?: string): Read {
  const text = line.trim();
  const nothing = { title: text, rest: text };
  const whole = wordsOf(text);
  if (whole.length < 2) return nothing;
  const read = (day: Day, rest: string): Read =>
    rest ? { title: begun(rest, was), day, rest } : nothing;
  /** The day is no name of a record, though its words stay. */
  const readWhole = ({ day, from }: Found): Read => ({
    ...{ title: begun(withoutEnd(text), was), day },
    rest: withoutEnd(text.slice(0, from)),
  });

  const clock = time.exec(text);
  const said = clock ? text.slice(0, clock.index) : text;
  // A day alone is what the task is called.
  if (readDay(joined(wordsOf(said)), at.now)) return nothing;
  if (clock) {
    const found = atEnd(said, at);
    if (found?.stays) return readWhole(found);
    const title = found && withoutEnd(said.slice(0, found.from));
    if (title) return read(found.day, `${title} ${clock[1] ?? "at"} ${clock[2]!}`);
  }
  const end = atEnd(text, at);
  if (end?.stays) return readWhole(end);
  if (end) return read(end.day, withoutEnd(text.slice(0, end.from)));
  const start = atStart(text, at);
  if (start) return read(start.day, withoutStart(text.slice(start.to)));
  const middle = inside(text, at);
  if (middle) return read(middle.day, text.slice(0, middle.from).trimEnd() + text.slice(middle.to));
  return nothing;
}

/** What a new line says. `now` is the day in the time zone of the workspace. */
export const readLine = (line: string, now: Day): Read => look(line, { now, isNew: () => true });

/** The line of a task, for changing it: "Send proposal to Halden, Friday". */
export function writeLine({ title, day }: Said, now: Day) {
  if (!day) return title;
  // A year is needed where the day alone would be read as that of another one.
  const ways = [dayLabel(day, now), shortDay(day, "0000-01-01")];
  return `${title}, ${ways.find((said) => readDay(said, now) === day) ?? day}`;
}

/**
 * The words that somebody left as they were, in their order. The words of the title come before the
 * day, so that one of them stays a word of the title where both could be meant.
 */
function keptWords(before: Word[], after: Word[]) {
  const plain = ({ text }: Word) => text.replace(/[.,;:!?]+$/, "");
  const [old, next] = [before.map(plain), after.map(plain)];
  // How many words fit from here on.
  const fit = Array.from({ length: old.length + 1 }, () => Array<number>(next.length + 1).fill(0));
  for (let one = old.length - 1; one >= 0; one -= 1)
    for (let other = next.length - 1; other >= 0; other -= 1)
      fit[one]![other] =
        old[one] === next[other]
          ? fit[one + 1]![other + 1]! + 1
          : Math.max(fit[one + 1]![other]!, fit[one]![other + 1]!);
  const kept = new Map<number, Word>();
  for (let [one, other] = [0, 0]; one < old.length && other < next.length;) {
    if (old[one] === next[other]) kept.set(after[other++]!.from, before[one++]!);
    else if (fit[one + 1]![other]! > fit[one]![other + 1]!) one += 1;
    else other += 1;
  }
  return kept;
}

/**
 * What the line of a task says after somebody changed it. `now` is the day on which `writeLine`
 * wrote it. What they did not touch stays as it is: the title and the day, and also words of the
 * title that look like a day.
 */
export function readChange(line: string, was: Said, now: Day): Read {
  const text = line.trim();
  const written = writeLine(was, now);
  const same: Read = { ...was, rest: was.title };
  if (!text || text === written.trim()) return same;
  const end = written.slice(was.title.length);
  if (was.day && text.endsWith(end)) {
    const left = text.slice(0, -end.length).trimEnd();
    const title = was.title.endsWith(",") ? left : left.replace(/[,\s]+$/, "");
    // A day without a title is no task, so nothing changes.
    return title ? { title: begun(title, was.title), day: was.day, rest: title } : same;
  }
  if (was.title && text.startsWith(was.title)) {
    const behind = text.slice(was.title.length);
    if (was.day && !withoutStart(behind)) return { title: was.title, rest: was.title };
    // Another day behind the same title. "x" stands for the title, whatever that ends in, unless
    // that leads to the day.
    const last = wordsOf(was.title).at(-1)?.text ?? "";
    const isLed =
      /^\s/.test(behind) &&
      [leans, denies, joins].some((lead) => lead.test(last) || isNamed(last, behind.trim()));
    const other = !isLed && /^[\s,;:]/.test(behind) && readLine(`x${behind}`, now);
    if (other && other.day && other.rest === "x")
      return { title: was.title, day: other.day, rest: was.title };
  }
  const kept = keptWords(wordsOf(written), wordsOf(text));
  const isTitle = (word: Word | undefined) => !!word && word.from < was.title.length;
  const isNew = (words: Word[]) => words.some(({ from }) => !isTitle(kept.get(from)));
  return look(line, { now, isNew }, was.title);
}

/** A record that a line can be about. */
export type Known = {
  kind: RecordKind;
  id: string;
  name: string;
  /** An open deal, or a company or contact with one. */
  isWorkedOn: boolean;
};

/** Words that begin a name and a sentence too. */
const common = new Set([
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
const partsOf = (text: string) =>
  text
    .normalize("NFC")
    .split(/[^\p{L}\p{M}\p{N}&]+/u)
    .filter(Boolean);
const isLarge = (word: string) => /^[\p{Lu}\p{Lt}]/u.test(word);

/** No name has a longer word, and the server refuses to look for one. */
const LONGEST = 60;
/**
 * The words of a line that can name a record, without accents and capital letters. A page asks for
 * records with these, and `recordIn` then chooses among them. Where one word finds more than an answer
 * holds, it asks for two neighbours together as well, or "Nora Berg" becomes another Berg.
 */
export function namesIn({ rest }: Pick<Read, "rest">): string[] {
  const large = partsOf(rest).flatMap((word, at) => {
    const plain = fold(word);
    // "Call them" is about nobody who is called so.
    return !isLarge(word) ||
      plain.length < 3 ||
      plain.length > LONGEST ||
      (at === 0 && common.has(plain))
      ? []
      : [plain];
  });
  return [...new Set(large)];
}

/**
 * What decides between two kinds: how much one counts that somebody works on, and which comes first
 * otherwise. Somebody is also called by their last name.
 */
const chosen: Record<RecordKind, { worked: number; place: number; byLast?: true }> = {
  company: { worked: 2, place: 0 },
  deal: { worked: 1, place: 1 },
  contact: { worked: 2, place: 2, byLast: true },
};
/** The one record that a line is about, by a name in it that is written with a capital letter. */
export function recordIn(read: Pick<Read, "rest">, records: Known[]): Known | undefined {
  const large = new Set(namesIn(read));
  const all = new Set(partsOf(read.rest).map(fold));
  /** How many words of its name stand there, if it is meant at all. */
  function hits({ kind, name }: Known) {
    const parts = partsOf(name).map(fold);
    const [first = "", last = ""] = [parts[0], parts.at(-1)];
    if (first.length > 2 && !common.has(first) && large.has(first))
      return parts.filter((part) => all.has(part)).length;
    // Whoever is called by an address has no last name.
    const isLast = chosen[kind].byLast && !name.includes("@") && last.length > 3;
    return isLast && large.has(last) ? 1 : 0;
  }
  const worked = ({ kind, isWorkedOn }: Known) => (isWorkedOn ? chosen[kind].worked : 0);
  const found = records.map((one) => ({ one, hits: hits(one) })).filter((one) => one.hits > 0);
  found.sort(
    ({ one: a, hits: more }, { one: b, hits: less }) =>
      less - more ||
      worked(b) - worked(a) ||
      chosen[a.kind].place - chosen[b.kind].place ||
      a.name.localeCompare(b.name, "en") ||
      (a.id < b.id ? -1 : 1),
  );
  return found[0]?.one;
}
