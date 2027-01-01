/**
 * How a text that somebody writes and the same text as others saved it become one.
 *
 * Everything follows from three texts: `saved` is what the server has, as far as this page knows,
 * `mine` is what stands in the editor, and `base` is what `mine` began from. A line that differs from
 * its `base` only here is a change of this person, and one that differs only in `saved` is a change of
 * somebody else. One that differs in both is a question. Until somebody answers it, `base` keeps the
 * line from before both, `mine` stays in the editor, and the server keeps what was saved first. So a
 * question is never written down by itself, and typing on in its line changes nothing else.
 *
 * The server puts lines together too, in `crates/actions/src/document/merge.rs`, whenever somebody
 * saved between two saves of this page. The two need not agree on which line became which. The page
 * takes what the server says for the truth, and only asks what that means for what was typed since.
 * It pairs lines by their words where the server counts them, because the lines of a question stand
 * under somebody's hands.
 */
import type { Choice, Conflict, Own, Question, Sent, Together } from "@/sync/records/together";
import { alike, most, pair } from "./pairs";
import { read } from "./read";
import { write } from "./write";

/** A line that says something. `isApart` if an empty one stands before it, or nothing at all. */
type Line = { text: string; isApart: boolean };

function linesOf(text: string) {
  const lines: Line[] = [];
  let isApart = true;
  for (const line of text ? text.split("\n") : []) {
    if (line) lines.push({ text: line, isApart });
    isApart = !line;
  }
  return lines;
}
const joined = (lines: Line[]) =>
  lines.map(({ text, isApart }, at) => (at ? (isApart ? "\n\n" : "\n") : "") + text).join("");
/** Lines from two texts can stand beside each other in a way that nobody writes. */
const tidied = (lines: Line[]) => write(read(joined(lines)));

/** The number of an item follows from what stands before it, so another one is no change. */
const keyOf = ({ text }: Line) => text.replace(/^\d{1,2}\.(?= |$)/, "1.");
/** Its words, without what makes it an item, a task, a heading or a quote. */
const saysOf = ({ text }: Line) =>
  text.replace(/^ *(?:(?:-|\d{1,2}\.|\[[ x]\]|#{1,3}|>)(?: +|$))+/, "");
const isSame = (one: Line, other: Line) => keyOf(one) === keyOf(other);
const areSame = (some: Line[], others: Line[]) =>
  some.length === others.length && some.every((one, at) => isSame(one, others[at]!));

/** What it is worth to say that one line became the other. */
function likeness(one: Line, other: Line) {
  if (isSame(one, other)) return 1;
  const [was, is] = [saysOf(one), saysOf(other)];
  // Whoever types on at the end of a line has not written another one.
  const worth = Math.max(alike(was, is), was && is.startsWith(was) ? 0.6 : 0);
  return worth > 0.3 ? worth : 0;
}
/** So many pairs of lines are compared word by word. */
const few = 10_000;

/** For each line of `base` which one of the `other` text it became, or nothing if it went. */
function became(base: Line[], other: Line[]) {
  const all: (number | undefined)[] = base.map(() => undefined);
  type Place = readonly [number, number];
  /** Pair what is worth it between two places, and go on with `then` between those pairs. */
  function between(
    [from, fromOther]: Place,
    [to, toOther]: Place,
    worth: (one: Line, other: Line) => number,
    then: (from: Place, to: Place) => void,
  ) {
    const [many, others] = [to - from, toOther - fromOther];
    const pairs =
      many * others > most
        ? []
        : pair(many, others, (i, j) => worth(base[from + i]!, other[fromOther + j]!));
    let last: Place = [from, fromOther];
    for (const [i, j] of [...pairs, [many, others] as const]) {
      if (i < many) all[from + i] = fromOther + j;
      then(last, [from + i, fromOther + j]);
      last = [from + i + 1, fromOther + j + 1];
    }
  }
  const inOrder = ([from, fromOther]: Place, [to, toOther]: Place) => {
    for (let i = 0; from + i < to && fromOther + i < toOther; i++) all[from + i] = fromOther + i;
  };
  const near = (from: Place, to: Place) => between(from, to, likeness, inOrder);
  let start = 0;
  while (start < base.length && start < other.length && isSame(base[start]!, other[start]!))
    all[start] = start++;
  let [end, endOther] = [base.length, other.length];
  while (end > start && endOther > start && isSame(base[end - 1]!, other[endOther - 1]!))
    all[--end] = --endOther;
  // Lines of others can come to stand on the other side of one that stayed, so all count at once. In
  // a long text that takes too long, and there the same lines come first.
  if ((end - start) * (endOther - start) <= few) near([start, start], [end, endOther]);
  else between([start, start], [end, endOther], (one, two) => (isSame(one, two) ? 1 : 0), near);
  return all;
}

/** What one side made of each line of `base`: the lines that are new before it, and itself. */
function changesOf(base: Line[], other: Line[]) {
  const all = became(base, other);
  let next = 0;
  const changes = all.map((at) => {
    if (at === undefined) return { added: [], now: undefined };
    const added = other.slice(next, at);
    next = at + 1;
    return { added, now: other[at]! };
  });
  return [...changes, { added: other.slice(next), now: undefined }];
}

/** `at` is the question that somebody answers. */
type Answer = { at: number; choice: Choice };

/** Put three texts together. */
function merge(own: Own, answer?: Answer) {
  const base = linesOf(own.base);
  const theirs = changesOf(base, linesOf(own.saved));
  const ours = changesOf(base, linesOf(own.mine));
  /** What the editor says, and what it began from. */
  const mine: Line[] = [];
  const began: Line[] = [];
  /** What can be saved now, and what `began` is once it is. */
  const want: Line[] = [];
  const beganThen: Line[] = [];
  const unsent: number[] = [];
  const questions: Question[] = [];
  for (const [at, { added, now: saved }] of theirs.entries()) {
    const our = ours[at]!;
    // Whoever writes the same adds nothing. What was saved first stands first.
    const more = areSame(added, our.added) ? [] : our.added;
    mine.push(...added, ...more);
    want.push(...added, ...more);
    beganThen.push(...added, ...more);
    began.push(...added);
    const saw = base[at];
    if (!saw) break;
    const isTheirs = !saved || !isSame(saved, saw);
    const isOurs = !our.now || !isSame(our.now, saw);
    const isEqual = saved && our.now ? isSame(saved, our.now) : saved === our.now;
    if (isTheirs && isOurs && !isEqual) {
      const question = questions.push({
        line: mine.length,
        saved: saved?.text,
        mine: our.now?.text,
      });
      const choice = answer?.at === question - 1 ? answer.choice : undefined;
      if (!choice) {
        if (our.now) mine.push(our.now);
        if (saved) want.push(saved);
        else unsent.push(beganThen.length);
        began.push(saw);
        beganThen.push(saw);
        continue;
      }
      const chosen = [
        ...(choice !== "mine" && saved ? [saved] : []),
        ...(choice !== "saved" && our.now ? [our.now] : []),
      ];
      mine.push(...chosen);
      want.push(...chosen);
      beganThen.push(...chosen);
      if (saved) began.push(saved);
      continue;
    }
    if (saved) began.push(saved);
    const now = isOurs ? our.now : saved;
    if (!now) continue;
    // Whether an empty line stands before it is a change of its own.
    const isApart = saved && saved.isApart !== saw.isApart ? saved.isApart : our.now!.isApart;
    const line = { text: now.text, isApart };
    mine.push(line);
    want.push(line);
    beganThen.push(line);
  }
  return {
    own: { base: joined(began), saved: own.saved, mine: tidied(mine) } satisfies Own,
    want: tidied(want),
    beganThen: joined(beganThen),
    unsent,
    questions,
  };
}

/**
 * The server kept what somebody else saved in these lines. There this person began from the line
 * before both, and not from the one that they sent. Each is found by its place, because another line
 * can say the same.
 */
function askedAgain({ base, unsent = [] }: Sent, conflicts: Conflict[]) {
  const lines = linesOf(base);
  /** Where each line that was sent stands here. */
  const places = [...lines.keys()].filter((at) => !unsent.includes(at));
  const now: (Line | undefined)[] = [...lines];
  const before: Line[][] = [...lines, undefined].map(() => []);
  for (const { saw, want, want_line } of conflicts) {
    const at = places[want_line] ?? lines.length;
    const line = lines[at];
    // One that stood in the place of an empty line is as new as before.
    if (want && line) now[at] = saw ? { text: saw, isApart: line.isApart } : undefined;
    // They had taken it out.
    else if (saw) before[at]!.push({ text: saw, isApart: true });
  }
  return joined(before.flatMap((more, at) => [...more, ...(now[at] ? [now[at]] : [])]));
}

/**
 * The places of what was sent that is there now, in the same order. Each line there stands for one
 * line that was sent, and sooner for one of those that were `kept` as they are. So another line that
 * says the same does not hide that one is missing.
 */
function placesOf(sent: Line[], there: Line[], kept: Set<number | undefined>) {
  let start = 0;
  const isKept = (at: number, atThere: number) =>
    kept.has(at) && atThere >= start && isSame(sent[at]!, there[atThere]!);
  while (start < there.length && isKept(start, start)) start++;
  let [end, endThere] = [sent.length, there.length];
  while (end > start && isKept(end - 1, endThere - 1)) [end, endThere] = [end - 1, endThere - 1];
  const [many, others] = [end - start, endThere - start];
  const worth = (one: number, other: number) => {
    if (!isSame(sent[start + one]!, there[start + other]!)) return 0;
    return kept.has(start + one) ? 1.001 : 1;
  };
  const pairs = many * others > most ? [] : pair(many, others, worth);
  return new Set([
    ...[...sent.keys()].filter((at) => at < start || at >= end),
    ...pairs.map(([at]) => start + at),
  ]);
}
/** What of a save is not at its place in the text that the server has now. */
function missing({ saw, want }: Sent, saved: string) {
  const [before, sent, there] = [linesOf(saw), linesOf(want), linesOf(saved)];
  const now = became(before, sent);
  /** What each line was that they left as it is. */
  const kept = new Set(
    now.filter((at, from) => at !== undefined && isSame(before[from]!, sent[at]!)),
  );
  const was = new Map(now.map((at, from) => [at, before[from]!]));
  const [found, said] = [placesOf(sent, there, kept), new Set(there.map(keyOf))];
  const conflicts: Conflict[] = [];
  for (const [at, { text: want }] of sent.entries()) {
    if (kept.has(at) || found.has(at)) continue;
    const line = was.get(at);
    // If another line says what this one said, nobody can tell which, so mine stands beside both.
    const saw = line && !said.has(keyOf(line)) ? line.text : "";
    conflicts.push({ saw, want, want_line: at });
  }
  // One that they took out is a question if another line stands in its place. Without words of its
  // own nobody can tell which one that is, and what somebody else saved stays.
  const theirs = became(before, there);
  for (const line of sent) said.add(keyOf(line));
  let gap = 0;
  for (const [from, at] of now.entries()) {
    const line = before[from]!;
    if (at !== undefined) gap = at + 1;
    else if (theirs[from] !== undefined && !said.has(keyOf(line)))
      conflicts.push({ saw: line.text, want_line: gap });
  }
  return conflicts;
}

/** The text of a note, which is put together line by line. */
export const byLines: Together = {
  sending(own) {
    if (own.mine === own.saved) return undefined;
    const { want, beganThen, unsent } = merge(own);
    if (want === own.saved) return undefined;
    return { saw: own.saved, want, base: beganThen, ...(unsent.length && { unsent }) };
  },
  heard: (own, saved) => merge({ ...own, saved }).own,
  answered: ({ mine }, sent, saved, conflicts) =>
    merge({ base: askedAgain(sent, conflicts), saved, mine }).own,
  missed: (sent, saved) => (sent.want === saved ? [] : missing(sent, saved)),
  questions: (own) => (own.base === own.saved ? [] : merge(own).questions),
  isSaved: ({ saved, mine }) => mine === saved,
  wrote({ saved, mine }) {
    // Somebody can write a line that stands there already once more.
    const theirs = linesOf(saved).map(keyOf);
    return tidied(
      linesOf(mine).filter((line) => {
        const at = theirs.indexOf(keyOf(line));
        if (at >= 0) theirs.splice(at, 1);
        return at < 0;
      }),
    );
  },
  choose: (own, at, choice) => merge(own, { at, choice }).own,
};
