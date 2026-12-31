import { retryAfter, type Store } from "./store";
import { createTold } from "./told";
import type { Choice, Own, Sent, Together } from "./together";
import type { FieldProblem, RecordData, Writes } from "./types";
import { nothing } from "./written";
import type { Adds, Hand, KeptWriting, KeptWritings, Sending, Writing, Written } from "./written";

/** Whoever types saves after resting for so long. */
const REST = 2_000;
/** An answer that takes longer is late. */
const SLOW = 2_000;
/** How long what somebody typed is only in memory. */
const STORE = 250;
const says = (record: RecordData, field: string) =>
  ((record as unknown as Record<string, unknown>)[field] as string | null | undefined) ?? "";
const dirtyCount = (all: Iterable<Writing>, isDirty: (one: Writing) => boolean) =>
  [...all].filter(isDirty).length;

/**
 * Records in which people write long texts together. They save themselves, and what others save
 * comes in while somebody types. All of it is kept until the server has it, also after they left
 * the page or reloaded it.
 */
export function createWriting({
  store,
  rules,
  write,
  kept,
  counted,
  began,
  ended,
  spokeSince,
}: {
  store: Store;
  /** How the texts of a kind are put together, by the field. */
  rules: (kind: string) => Record<string, Together>;
  write: Writes["write"];
  kept: KeptWritings;
  /** Another number of them has something that is not known to be saved. */
  counted: () => void;
  /** This operation goes out for the first time, and `ended` with what the history calls it. */
  began: (operation: string, of: { kind: string; id: string; isNew: boolean }) => void;
  ended: (operation: string, mark?: string, joined?: string) => void;
  /** They said something else beside the texts while the first save was on its way. */
  spokeSince: (of: { kind: string; id: string }, adds: Adds) => void;
}) {
  const told = createTold();
  const all = new Map<string, Writing>();
  const states = new Map<string, Written>();
  let unsaved = 0;
  let isOver = false;
  /** Whoever waits until nothing of a record is on its way, by its ID. */
  const waiting = new Map<string, (() => void)[]>();
  // The server knows nothing of one that has no letter yet.
  const shown = () => [...all.values()].flatMap(({ id, adds }) => (adds ? [] : [id]));
  const show = () => (hide ??= store.show(shown, true));
  let hide: (() => void) | undefined;

  const fieldsOf = (one: Writing) => Object.entries(rules(one.kind));
  const isDirty = (one: Writing) =>
    !!one.sent ||
    fieldsOf(one).some(([field, rule]) => one.own[field] && !rule.isSaved(one.own[field]));

  /** The records on whose pages somebody sees the notes. */
  const visited = new Map<string, number>();
  /** Until a list has a new one, only this page can show it there. */
  const isAwaited = (one: Writing) => !!one.isNew && !one.adds && !!visited.get(one.on ?? "");

  /** Something about it is different now. */
  function changed(one: Writing) {
    // Whoever still looks at it hears of that, and nobody else needs it.
    if (!one.viewers && !isDirty(one) && !isAwaited(one)) {
      [one.rest, one.retry, one.slow, one.takes, one.stores].forEach(clearTimeout);
      all.delete(one.id);
      states.delete(one.id);
    }
    keepSoon(one);
    const now = dirtyCount(all.values(), isDirty);
    if (now !== unsaved) {
      unsaved = now;
      counted();
    }
    told.tell(one.id);
    told.tell("left");
    // The next save of it goes in the same moment.
    if (waiting.has(one.id))
      queueMicrotask(() => {
        if (all.get(one.id)?.sent) return;
        const those = waiting.get(one.id) ?? [];
        waiting.delete(one.id);
        those.forEach((go) => go());
      });
  }
  function keep(one: Writing) {
    clearTimeout(one.stores);
    one.stores = undefined;
    if (isOver) return;
    const { kind, id, version, own, sent, refused, isRestored, isGone, adds, on } = one;
    const now = { kind, id, version, own, sent, refused, isRestored, isGone, adds, on };
    if (isDirty(one)) kept.set(now);
    else kept.delete(id);
  }
  function keepSoon(one: Writing) {
    if (isDirty(one)) one.stores ??= setTimeout(() => keep(one), STORE);
    else keep(one);
  }
  /** What stands in the editors now, which can be more than they told. */
  function pull(one: Writing) {
    for (const [field, hand] of one.hands) {
      const own = one.own[field];
      if (own) one.own = { ...one.own, [field]: { ...own, mine: hand.text() } };
    }
  }
  /** Put other texts there. Nothing of it is done if an editor cannot take them now. */
  function put(one: Writing, next: Record<string, Own>, isOwn = false) {
    for (const [field, hand] of one.hands) {
      const [was, is] = [one.own[field]?.mine, next[field]?.mine];
      if (is !== undefined && is !== was && !hand.take(is, isOwn)) return false;
    }
    one.own = next;
    return true;
  }

  /** Take in what the server has, once nothing is on its way that could be a part of it. */
  function fold(one: Writing) {
    if (one.adds) return;
    if (store.isGone(one.id)) return gone(one);
    const record = store.get(one.id);
    if (!record || record.partial || one.isGone) return;
    const { sent, answer } = one;
    if (sent && !answer) return;
    if (record.version < (answer?.version ?? one.version + 1)) return;
    pull(one);
    const next: Record<string, Own> = {};
    for (const [field, rule] of fieldsOf(one)) {
      const [saved, own] = [says(record, field), one.own[field]];
      const mine = sent?.fields[field];
      if (!own) next[field] = { base: saved, saved, mine: saved };
      else if (one.isRestored) next[field] = { base: saved, saved, mine: own.mine };
      else if (mine) {
        const lines = answer!.conflicts.filter((line) => line.field === field);
        next[field] = rule.answered(own, mine, saved, lines);
      } else next[field] = own.saved === saved ? own : rule.heard(own, saved);
    }
    clearTimeout(one.takes);
    if (!put(one, next)) {
      one.takes = setTimeout(() => fold(one), STORE);
      return;
    }
    one.version = record.version;
    one.sent = one.answer = undefined;
    one.stopped = record.trashed_at ? "trashed" : undefined;
    if (one.isRestored) one.isRestored = isDirty(one);
    changed(one);
    onward(one);
  }
  /** The record is erased, and with it everything that others wrote. */
  function gone(one: Writing) {
    if (one.isGone) return;
    pull(one);
    const left = fieldsOf(one).flatMap(([field, rule]) => {
      const own = one.own[field];
      return own ? [[field, { base: "", saved: "", mine: rule.wrote(own) }] as const] : [];
    });
    one.own = Object.fromEntries(left);
    one.sent = one.answer = one.refused = one.last = undefined;
    [one.isGone, one.isRestored] = [true, false];
    [one.rest, one.retry, one.takes].forEach(clearTimeout);
    one.hands.clear();
    changed(one);
  }

  /** Send what is left, unless they are typing. Then it goes with the rest. */
  function onward(one: Writing) {
    if (!one.rest) send(one);
  }
  /** Save it now, as far as nothing stands in the way. */
  function send(one: Writing, isLast = false) {
    clearTimeout(one.rest);
    one.rest = undefined;
    if (isOver) return;
    if (one.sent) {
      if (!one.asking && !one.answer) void ask(one, isLast);
      return;
    }
    if (one.stopped || one.isRestored || one.isGone || one.version < one.least) return;
    // Its first save is read before the next one goes.
    if (!one.adds && !one.version) return;
    pull(one);
    const fields: Record<string, Sent> = {};
    for (const [field, rule] of fieldsOf(one)) {
      const own = one.own[field];
      const sending = own && rule.sending(own);
      if (sending && one.refused?.[field]?.want !== sending.want) fields[field] = sending;
    }
    const what = JSON.stringify(fields);
    if (!Object.keys(fields).length || one.last === what) return changed(one);
    one.last = what;
    const { kind, id, version, adds } = one;
    one.sent = { operation: crypto.randomUUID(), fields, ...(adds ? { adds } : { version }) };
    one.isAgain = false;
    began(one.sent.operation, { kind, id, isNew: !!adds });
    changed(one);
    void ask(one, isLast);
  }
  /** Ask for the save, or what became of it. */
  async function ask(one: Writing, isLast = false) {
    const sent = one.sent!;
    clearTimeout(one.retry);
    one.asking = sent;
    // Before it leaves, or a reload could send the same text as another request.
    keep(one);
    clearTimeout(one.slow);
    one.slow = setTimeout(() => {
      one.isSlow = true;
      changed(one);
    }, SLOW);
    const all = Object.entries(sent.fields);
    const what = sent.adds
      ? {
          add: {
            ...sent.adds,
            ...Object.fromEntries(all.map(([field, { want }]) => [field, want])),
          },
        }
      : {
          ...(sent.version && { version: sent.version }),
          edit: all.map(([field, { saw, want }]) => ({
            ...{ field, saw: saw || null, want: want || null },
          })),
        };
    const answer = await write(sent.operation, one.kind, one.id, what, isLast);
    if (one.asking === sent) one.asking = undefined;
    // It is erased, or another history counts by now.
    if (isOver || one.sent !== sent) return;
    clearTimeout(one.slow);
    if (!answer || ("problems" in answer && one.isAgain && isAccess(answer.problems))) {
      // Without access nobody says what became of the first one either.
      one.isAgain = true;
      one.retry = setTimeout(() => void ask(one), retryAfter(++one.failures));
      return changed(one);
    }
    [one.failures, one.isSlow, one.isAgain] = [0, false, false];
    if ("version" in answer) {
      const { revision, mark, version, conflicts } = answer;
      one.answer = { version, conflicts };
      if (one.refused)
        one.refused = without(one.refused, (field) => field in sent.fields && !!sent.fields[field]);
      if (revision && mark) store.rely({ revision, mark });
      ended(sent.operation, mark, answer.joined);
      const { adds } = one;
      one.adds = undefined;
      changed(one);
      if (JSON.stringify(adds) !== JSON.stringify(sent.adds))
        spokeSince({ kind: one.kind, id: one.id }, adds!);
      fold(one);
      if (one.answer) store.reread(one.id);
      return;
    }
    refuse(one, sent, answer.problems);
  }
  function refuse(one: Writing, { operation, fields, adds }: Sending, problems: FieldProblem[]) {
    one.sent = one.last = undefined;
    ended(operation);
    // The words count more than whom they are about, who can be gone by now.
    const beside = problems.filter(({ field }) => field && adds && field in adds);
    if (one.adds && beside.length) {
      one.adds = without(one.adds, (field) => beside.some((problem) => problem.field === field));
      changed(one);
      return onward(one);
    }
    const inFields = problems.filter(({ field }) => field && field in fields);
    for (const { field, problem } of inFields)
      if (problem === "changed") one.least = one.version + 1;
      else one.refused = { ...one.refused, [field!]: { want: fields[field!]!.want, problem } };
    if (!inFields.length) one.stopped = problems[0]!.problem;
    changed(one);
    if (!one.adds) store.reread(one.id);
    fold(one);
    if (inFields.length) onward(one);
  }

  function begin(kind: string, id: string): Writing {
    const known = all.get(id);
    if (known) return known;
    const one = { kind, id, version: 0, own: {}, least: 0, failures: 0 };
    const made: Writing = { ...one, viewers: 0, hands: new Map() };
    all.set(id, made);
    return made;
  }
  /** What was there before a reload. What was on its way then is asked about first. */
  function load() {
    for (const one of kept.all()) {
      const made = Object.assign(begin(one.kind, one.id), one);
      made.isAgain = !!made.sent;
      made.isOwn = made.isNew = !!made.adds;
      if (made.sent) made.failures = 1;
    }
    if (!all.size) return;
    unsaved = dirtyCount(all.values(), isDirty);
    counted();
    show();
    for (const one of all.values())
      if (one.sent) void ask(one);
      else if (one.adds) send(one);
  }

  function look(id: string): Written {
    const one = all.get(id);
    if (!one) return nothing;
    const questions = fieldsOf(one).flatMap(([field, rule]) => {
      const own = one.own[field];
      const asked = own && !one.isRestored && !one.isGone ? rule.questions(own) : [];
      return asked.length ? [[field, asked] as const] : [];
    });
    // One that says something else by now waits only for its turn.
    const refused = Object.entries(one.refused ?? {}).filter(([field, { want }]) => {
      const own = one.own[field];
      return own && rules(one.kind)[field]!.sending(own)?.want === want;
    });
    return {
      isUnborn: !!one.adds,
      isRead: !!one.version || !!one.isGone || !!one.isOwn,
      isUnsaved: isDirty(one) && (one.failures > 0 || !!one.isSlow || !!one.stopped),
      problem: isDirty(one) ? one.stopped : undefined,
      refused: Object.fromEntries(refused.map(([field, { problem }]) => [field, problem])),
      questions: Object.fromEntries(questions),
      ...{ isRestored: !!one.isRestored, isGone: !!one.isGone },
    };
  }

  return {
    load,
    /**
     * Somebody begins a new record on the page of another one. Nobody hears of it before its first
     * letter, and without one it is gone once they leave it.
     */
    start(kind: string, on: string, adds: Adds) {
      // One that they never came to see is nothing by now.
      for (const { id, adds, viewers } of [...all.values()])
        if (adds && !viewers && !isDirty(all.get(id)!)) all.delete(id);
      const one = begin(kind, crypto.randomUUID());
      const nothing = { base: "", saved: "", mine: "" };
      one.own = Object.fromEntries(fieldsOf(one).map(([field]) => [field, nothing]));
      Object.assign(one, { on, adds, isOwn: true, isNew: true });
      told.tell("left");
      return one.id;
    },
    /** What a new one says beside its texts, until the server has it. */
    beside: (id: string) => all.get(id)?.adds,
    /** Give up a new one that has no letter. False if there is more to it than that. */
    drop(id: string) {
      const one = all.get(id);
      if (one) pull(one);
      if (!one?.adds || isDirty(one)) return false;
      all.delete(id);
      told.tell("left");
      return true;
    },
    /** Say something else there. False once that is a change like any other. */
    say(id: string, adds: Adds) {
      const one = all.get(id);
      if (!one?.adds) return false;
      one.adds = { ...one.adds, ...adds };
      changed(one);
      return true;
    },
    /**
     * Those that this person began on the page of this record and that no list has shown yet, the
     * newest first. `isWritten` is for those with a letter, which are the only ones that count.
     */
    newOn(on: string, isWritten = false) {
      const isHere = (one: Writing) =>
        !!one.isNew && one.on === on && !one.isGone && one.stopped !== "trashed";
      const isThere = (one: Writing) => !one.adds || isDirty(one);
      const those = [...all.values()].filter((one) => isHere(one) && (!isWritten || isThere(one)));
      return those
        .map(({ id }) => id)
        .toReversed()
        .join(" ");
    },
    /** Somebody sees what is written on the page of this record until the returned function is called. */
    visit(on: string) {
      visited.set(on, (visited.get(on) ?? 0) + 1);
      return () => {
        visited.set(on, visited.get(on)! - 1);
        // They can be back in the same moment.
        queueMicrotask(() => [...all.values()].forEach((one) => one.on === on && changed(one)));
      };
    },
    /** A list shows these, and says from now on whether they are there. */
    listed(ids: string[]) {
      const those = ids.flatMap((id) => (all.get(id)?.isNew ? [all.get(id)!] : []));
      for (const one of those) {
        one.isNew = false;
        changed(one);
      }
      if (those.length) told.tell("left");
    },
    /** Done once the server has what they wrote in it, or cannot have it now. */
    settled(id: string) {
      const one = all.get(id);
      if (one) send(one);
      if (!one?.sent) return Promise.resolve();
      return new Promise<void>((go) => {
        waiting.set(id, [...(waiting.get(id) ?? []), go]);
      });
    },
    /** Somebody writes in this record until the returned function is called. */
    open(kind: string, id: string, on?: string) {
      const one = begin(kind, id);
      one.on = on;
      one.viewers++;
      show();
      store.load();
      fold(one);
      return () => {
        pull(one);
        one.viewers--;
        if (isDirty(one)) send(one);
        // The editor closes after this, and can still have a last letter.
        queueMicrotask(() => changed(one));
      };
    },
    /** This editor has the text of a field from now on. */
    hold(id: string, field: string, hand: Hand) {
      const one = all.get(id);
      const own = one?.own[field];
      if (!one || !own || one.isGone) return () => {};
      if (hand.text() !== own.mine) hand.take(own.mine);
      one.hands.set(field, hand);
      return () => {
        if (one.hands.get(field) === hand) one.hands.delete(field);
      };
    },
    /**
     * Those in the trash or erased, with something that this person wrote on the page of this record
     * and that is not saved. That page lists them no more. Without a record it is all of them.
     */
    leftOn(on?: string) {
      const isLeft = (one: Writing) => !!one.isGone || one.stopped === "trashed";
      const left = [...all.values()].filter(
        (one) => (on === undefined || one.on === on) && isLeft(one) && isDirty(one),
      );
      return left.map(({ id }) => id).join(" ");
    },
    watchLeft: (changed: () => void) => told.watch("left", changed),
    /** What only this person wrote in a field. */
    wrote(id: string, field: string) {
      const one = all.get(id);
      const own = one?.own[field];
      return own && rules(one.kind)[field]!.wrote(own);
    },
    /** What this person sees in a field. */
    text: (id: string, field: string) => all.get(id)?.own[field]?.mine,
    saved: (id: string, field: string) => all.get(id)?.own[field]?.saved,
    type(id: string, field: string, text: string) {
      const one = all.get(id);
      const own = one?.own[field];
      if (!one || !own || one.isGone || own.mine === text) return;
      one.own = { ...one.own, [field]: { ...own, mine: text } };
      one.last = undefined;
      if (one.stopped !== "trashed") one.stopped = undefined;
      clearTimeout(one.rest);
      // From its first letter a new one is there, and what follows goes once they rest.
      one.rest = setTimeout(() => send(one), one.adds && !one.sent ? 0 : REST);
      changed(one);
      // The last letters can come after they left.
      if (!one.viewers) send(one);
    },
    /** They left a field. */
    leave(id: string) {
      const one = all.get(id);
      if (one) send(one);
    },
    choose(id: string, field: string, at: number, choice: Choice) {
      const one = all.get(id);
      const own = one?.own[field];
      if (!one || !own) return;
      pull(one);
      const next = rules(one.kind)[field]!.choose(one.own[field]!, at, choice);
      if (!put(one, { ...one.own, [field]: next }, choice === "saved")) return;
      one.last = undefined;
      changed(one);
      send(one);
    },
    /** Which of two whole texts counts after the database went back to a copy. */
    chooseAll(id: string, choice: "saved" | "mine") {
      const one = all.get(id);
      if (!one) return;
      pull(one);
      const next = Object.entries(one.own).map(([field, { saved, mine }]) => {
        return [field, { base: saved, saved, mine: choice === "saved" ? saved : mine }] as const;
      });
      if (!put(one, Object.fromEntries(next))) return;
      one.isRestored = false;
      changed(one);
      send(one);
    },
    /** Give up everything that is not saved. */
    discard(id: string) {
      const one = all.get(id);
      if (!one) return;
      const next = Object.entries(one.own).map(([field, own]) => {
        return [field, { base: own.saved, saved: own.saved, mine: own.saved }] as const;
      });
      if (!put(one, Object.fromEntries(next))) return;
      one.sent = one.answer = one.refused = one.stopped = undefined;
      changed(one);
    },
    /** The same as before while it says the same. */
    state(id: string): Written {
      const [now, last] = [look(id), states.get(id)];
      if (last && JSON.stringify(last) === JSON.stringify(now)) return last;
      if (all.has(id)) states.set(id, now);
      return now;
    },
    watch: told.watch,
    /** Another version of a record was read, or that there is none. */
    read(id: string) {
      const one = all.get(id);
      if (one) fold(one);
    },
    /** The database went back to a copy. Nothing is sent before its person chose. */
    restored() {
      for (const one of all.values()) {
        if (one.isGone) continue;
        pull(one);
        if (one.adds) {
          // It was in no history, so there is nothing to choose from.
          one.sent = one.last = undefined;
          clearTimeout(one.retry);
          send(one);
          continue;
        }
        one.isRestored = isDirty(one);
        one.sent = one.answer = one.refused = one.last = one.stopped = undefined;
        [one.version, one.least, one.failures, one.isSlow] = [0, 0, 0, false];
        [one.rest, one.retry, one.takes].forEach(clearTimeout);
        one.rest = undefined;
        changed(one);
        fold(one);
      }
    },
    /** The server answers again. */
    askAgain() {
      for (const one of all.values())
        if (one.sent && one.failures && !one.asking && !one.answer) void ask(one);
    },
    /** The page goes out of sight, and maybe never comes back. */
    flush() {
      for (const one of [...all.values()]) {
        pull(one);
        send(one, true);
        keep(one);
      }
    },
    unsaved: () => unsaved,
    /**
     * Nothing is sent any more. Gives what this person wrote and the server does not have, which
     * stays where it is kept only if they come back.
     */
    end(comesBack: boolean): KeptWriting[] {
      const left = [...all.values()].filter((one) => {
        pull(one);
        return isDirty(one);
      });
      for (const one of all.values()) {
        if (comesBack) keep(one);
        else kept.delete(one.id);
        [one.rest, one.retry, one.slow, one.takes, one.stores].forEach(clearTimeout);
      }
      isOver = true;
      hide?.();
      return left;
    },
  };
}

const isAccess = (problems: FieldProblem[]) =>
  problems.some(({ problem }) => problem === "forbidden" || problem === "unauthorized");
const without = <T>(all: Record<string, T>, isOut: (key: string) => boolean) =>
  Object.fromEntries(Object.entries(all).filter(([key]) => !isOut(key)));
