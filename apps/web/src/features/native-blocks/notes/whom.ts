/** Whom a note can mention: the team, contacts, companies and deals, by how their names begin. */
import { fold } from "@/lib/fold";
import type { Mention } from "./format";

/** One that somebody can choose. */
export type Who = Mention & { name: string };
/** What a search found, the best first, and whether that is all there is. */
export type Found = { found: Who[]; isAll: boolean };
type Kind = Exclude<Mention["mention"], "member">;

/** In this order they stand, behind the team. */
const kinds: Kind[] = ["contact", "company", "deal"];
/** So many rows a list has. */
export const MOST = 7;
/** So long nobody types before the server is asked. */
const PAUSE = 80;
/** A list above the text waits so long for answers, because its rows would move with each of them. */
const PATIENCE = 600;

/** The same words as the server makes of them. */
const wordsOf = (text: string) => fold(text).split(/\s+/).filter(Boolean);
/** Each word begins a word of the name. Nothing at all begins every name. */
function begins(name: string, words: string[]) {
  const parts = wordsOf(name);
  return words.every((word) => parts.some((part) => part.startsWith(word)));
}
const isFirst = (name: string, [first = ""]: string[]) => fold(name).trimStart().startsWith(first);

export type Everybody = {
  /** The members, in the order of their names. */
  team: Who[];
  /** Nothing if nobody answered. */
  find: (kind: Kind, text: string) => Promise<Found | undefined>;
  isErased: (one: Who) => boolean;
};
export type Whom = ReturnType<typeof createWhom>;
/**
 * The list behind one "@". It shows at once what is certain, and what an answer brings later goes
 * below: a row that somebody sees stays in its place until they type on.
 */
export function createWhom(given: Everybody) {
  let { team, find, isErased } = given;
  const watching = new Set<() => void>();
  let now: { rows: Who[]; marked: number; failed: boolean } = {
    rows: [],
    marked: 0,
    failed: false,
  };
  /** What is typed behind the "@". Nothing while no list is open. */
  let text: string | undefined;
  let isAbove = false;
  let isPatient = false;
  /** What came while this list is open, by the kind and what was asked. */
  let answers = new Map<Kind, Map<string, Found>>();
  let failed = new Set<Kind>();
  let pause: ReturnType<typeof setTimeout> | undefined;
  let patience: ReturnType<typeof setTimeout> | undefined;

  function show(change: Partial<typeof now>) {
    now = { ...now, ...change };
    watching.forEach((tell) => tell());
  }
  /** The best that is known for these words, and whether the server has nothing to add. */
  function knownOf(kind: Kind, typed: string): Found | undefined {
    const all = answers.get(kind);
    const own = all?.get(typed);
    if (own) return own;
    for (let end = typed.length - 1; end >= 0; end--) {
      const before = all?.get(typed.slice(0, end));
      if (before) return before;
    }
    return undefined;
  }
  const isSettled = (kind: Kind, typed: string) =>
    failed.has(kind) || !!answers.get(kind)?.has(typed) || !!knownOf(kind, typed)?.isAll;

  /** Every row whose place is certain by now, in the order of the list. */
  function certain(typed: string) {
    const words = wordsOf(typed);
    const members = team.filter(({ name }) => begins(name, words));
    const known = kinds.map((kind) => ({
      isSettled: isSettled(kind, typed),
      found: (knownOf(kind, typed)?.found ?? []).filter(({ name }) => begins(name, words)),
    }));
    const rows = members.filter(({ name }) => isFirst(name, words));
    for (const { isSettled, found } of known) {
      rows.push(...found.filter(({ name }) => isFirst(name, words)));
      if (!isSettled) return rows.length ? rows : members;
    }
    rows.push(...members.filter(({ name }) => !isFirst(name, words)));
    for (const { found } of known) rows.push(...found.filter(({ name }) => !isFirst(name, words)));
    return rows;
  }
  const isDone = (typed: string) => kinds.every((kind) => isSettled(kind, typed));

  /** Keep every row that is there, and put below it what belongs there as well. */
  function settle() {
    if (text === undefined) return;
    const typed = text.trim();
    if (isAbove && !isPatient && !isDone(typed)) return show({ rows: [], failed: false });
    const isLate = isAbove && isPatient && now.rows.length > 0;
    const isThere = (one: Who) => now.rows.some(({ id }) => id === one.id);
    const more = certain(typed).filter((one) => !isErased(one) && !isThere(one));
    const rows = isLate ? now.rows : [...now.rows, ...more].slice(0, MOST);
    show({ rows, failed: rows.length > 0 && failed.size > 0 });
  }
  function search(typed: string) {
    for (const kind of kinds) {
      if (isSettled(kind, typed)) continue;
      void find(kind, typed).then((found) => {
        // They closed it meanwhile, and the next one asks anew.
        if (text === undefined || (!found && text.trim() !== typed)) return;
        if (found) {
          const all = answers.get(kind) ?? new Map<string, Found>();
          answers.set(kind, all.set(typed, found));
        } else failed.add(kind);
        settle();
      });
    }
  }
  function close() {
    clearTimeout(pause);
    clearTimeout(patience);
    text = undefined;
    answers = new Map();
    failed = new Set();
    if (now.rows.length || now.failed) show({ rows: [], marked: 0, failed: false });
  }
  return {
    /** The team can be another one now. */
    know: (next: Everybody) => void ({ team, find, isErased } = next),
    get: () => now,
    watch: (changed: () => void) => {
      watching.add(changed);
      return () => void watching.delete(changed);
    },
    /** They typed this behind the "@". `above` says where the list stands once it opens. */
    ask(next: string, above: boolean) {
      if (next === text) return;
      const isNew = text === undefined;
      clearTimeout(pause);
      clearTimeout(patience);
      text = next;
      [isAbove, isPatient] = [above, false];
      failed = new Set();
      now = { rows: [], marked: 0, failed: false };
      const typed = next.trim();
      if (!isDone(typed)) {
        pause = setTimeout(() => search(typed), isNew ? 0 : PAUSE);
        if (above)
          patience = setTimeout(() => {
            isPatient = true;
            settle();
          }, PATIENCE);
      }
      settle();
    },
    close,
    /** Go up or down, and round at the ends. */
    move(by: 1 | -1) {
      const { length } = now.rows;
      show({ marked: (now.marked + by + length) % length });
    },
    mark: (at: number) => at !== now.marked && show({ marked: at }),
    /** The one that somebody takes, unless it was erased while it stood there. */
    chosen(at = now.marked) {
      const one = now.rows[at];
      return one && !isErased(one) ? one : undefined;
    },
  };
}
