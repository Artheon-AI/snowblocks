import { retryAfter, type Store } from "./store";
import { createTold } from "./told";
import type { Own, Sent, Together } from "./together";
import { createTurns } from "./turns";
import { createAdd } from "./add-written";
import { createCheck } from "./check-new";
import { createChoices } from "./choices";
import { without } from "./named";
import { createPlaces } from "./places";
import { createSaid } from "./said";
import { asked, isAccess } from "./sending";
import type { FieldProblem, RecordData, Writes } from "./types";
import type { Adds, Hand, KeptWriting, KeptWritings, Sending, Writing } from "./written";

/** Whoever types saves after resting for so long. */
const REST = 2_000;
/** An answer that takes longer is late. */
const SLOW = 2_000;
/** How long what somebody typed is only in memory, for a text that takes a while to write down. */
const STORE = 250;
/** One with fewer letters is kept as soon as its letter is on the screen. */
const SHORT = 5_000;
const says = (record: RecordData, field: string) =>
  ((record as unknown as Record<string, unknown>)[field] as string | null | undefined) ?? "";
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
  kept: Pick<KeptWritings, "set" | "delete" | "watch">;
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
  const said = createSaid(all, rules);
  const { fieldsOf, isDirty, state } = said;
  let unsaved = 0;
  let isOver = false;
  let deaf: (() => void) | undefined;
  /** Whoever waits until nothing of a record is on its way, by its ID. */
  const waiting = new Map<string, (() => void)[]>();
  // The server knows nothing of one that has no letter yet.
  const shown = () =>
    [...all.values()].flatMap(({ id, adds, checks = [] }) => (adds ? checks : [id, ...checks]));
  const show = () => (hide ??= store.show(shown, true));
  let hide: (() => void) | undefined;

  function recount() {
    const now = [...all.values()].filter(isDirty).length;
    if (now === unsaved) return;
    unsaved = now;
    counted();
  }
  /** Say on which version they wrote what waits, before this page takes in a newer one. */
  function date(one: Writing) {
    if (!isDirty(one)) one.since = undefined;
    else if (one.version) one.since ??= one.version;
  }
  /** Something about it is different now. */
  function changed(one: Writing) {
    date(one);
    // Whoever still looks at it hears of that, and nobody else needs it.
    if (!one.viewers && !isDirty(one) && !places.isAwaited(one)) {
      [one.rest, one.retry, one.slow, one.takes, one.stores].forEach(clearTimeout);
      all.delete(one.id);
      said.forget(one.id);
    }
    keepSoon(one);
    recount();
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
  /** False if it is not theirs any more. */
  function keep(one: Writing) {
    clearTimeout(one.stores);
    one.stores = undefined;
    if (isOver || (isDirty(one) && all.get(one.id) !== one)) return false;
    const { kind, id, version, since, own, sent, refused, adds, on } = one;
    const { isRestored, isGone, isLook } = one;
    const now = {
      ...{ kind, id, version, since, own, sent, refused, adds, on },
      ...{ isRestored, isGone, isLook },
    };
    if (!isDirty(one)) kept.delete(id);
    const is = isDirty(one) && kept.set(now);
    if (is === "lost") {
      lose(one);
      return false;
    }
    if (!!one.isOnlyHere !== (is === "here")) {
      one.isOnlyHere = is === "here";
      told.tell(id);
    }
    return true;
  }
  function keepSoon(one: Writing) {
    const isShort = Object.values(one.own).every(({ mine }) => mine.length < SHORT);
    if (isDirty(one)) one.stores ??= setTimeout(() => keep(one), isShort ? 0 : STORE);
    else keep(one);
  }
  /** They signed out in another window, or another one went on with it while this one slept. */
  function lose(one: Writing) {
    [one.rest, one.retry, one.slow, one.stores].forEach(clearTimeout);
    one.rest = one.stores = undefined;
    one.sent = one.answer = one.refused = one.stopped = one.adds = one.checks = undefined;
    one.isBack = one.isLook = one.isRestored = one.isOnlyHere = false;
    const next = Object.entries(one.own).map(([field, { saved }]) => {
      return [field, { base: saved, saved, mine: saved }] as const;
    });
    // A letter that takes several keys is done in a moment.
    if (!put(one, Object.fromEntries(next))) one.takes = setTimeout(() => lose(one), STORE);
    else changed(one);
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
    // A new one was asked for before it was saved, and is read again since.
    if (store.isGone(one.id) && store.isCurrent(one.id)) return gone(one);
    const record = store.get(one.id);
    if (!record || record.partial || one.isGone) return;
    const { sent, answer } = one;
    if (sent && !answer) return;
    // What the server made of the save has to be in it.
    if (answer && !answer.conflicts && !store.isCurrent(one.id)) return;
    const isBack = !!one.isBack && !sent;
    // What this page read before can be older than what another window wrote on.
    if (isBack && !store.isCurrent(one.id)) return;
    one.isBack = false;
    if (isBack) {
      const isOther = fieldsOf(one).some(
        ([field]) => one.own[field] && one.own[field].saved !== says(record, field),
      );
      // The database went back to a copy while nobody was here.
      if (record.version < one.version || (record.version === one.version && isOther))
        [one.isRestored, one.version] = [true, 0];
      if (record.trashed_at) one.stopped = "trashed";
      changed(one);
      if (record.version <= one.version) return turns.take(one);
    }
    if (record.version < (answer?.version ?? one.version + 1)) return;
    pull(one);
    date(one);
    const next: Record<string, Own> = {};
    for (const [field, rule] of fieldsOf(one)) {
      const [saved, own] = [says(record, field), one.own[field]];
      const mine = sent?.fields[field];
      if (!own) next[field] = { base: saved, saved, mine: saved };
      else if (one.isRestored) next[field] = { base: saved, saved, mine: own.mine };
      else if (mine) {
        const lines = answer!.conflicts?.filter((line) => line.field === field);
        next[field] = rule.answered(own, mine, saved, lines ?? rule.missed?.(mine, saved) ?? []);
      } else next[field] = own.saved === saved ? own : rule.heard(own, saved);
    }
    clearTimeout(one.takes);
    if (!put(one, next)) {
      one.takes = setTimeout(() => fold(one), STORE);
      return;
    }
    if (one.isRestored) one.since = undefined;
    // They typed on while a new one was on its way, which had no version yet.
    else if (answer) one.since ??= answer.version;
    one.version = record.version;
    one.sent = one.answer = undefined;
    one.stopped = record.trashed_at ? "trashed" : undefined;
    if (one.isRestored) one.isRestored = isDirty(one);
    // Without a line of their own there is nothing to look through.
    if (one.isLook) one.isLook = wroteIn(one);
    changed(one);
    onward(one);
  }
  const wroteIn = (one: Writing) =>
    fieldsOf(one).some(([field, rule]) => one.own[field] && !!rule.wrote(one.own[field]));
  /** The record is erased, and with it everything that others wrote. */
  function gone(one: Writing) {
    if (one.isGone) return;
    pull(one);
    const left = fieldsOf(one).flatMap(([field, rule]) => {
      const own = one.own[field];
      return own ? [[field, { base: "", saved: "", mine: rule.wrote(own) }] as const] : [];
    });
    one.own = Object.fromEntries(left);
    one.sent = one.answer = one.refused = one.last = one.adds = one.stopped = undefined;
    [one.isGone, one.isRestored, one.isLook, one.isBack] = [true, false, false, false];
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
    if (one.stopped || one.isRestored || one.isGone || one.isLook || one.isBack) return;
    if (one.checks || one.version < one.least) return;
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
    const { kind, id, version, since = version, adds } = one;
    one.sent = {
      ...{ operation: crypto.randomUUID(), fields },
      ...(adds ? { adds } : { version: since }),
    };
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
    if (!keep(one)) return;
    clearTimeout(one.slow);
    one.slow = setTimeout(() => {
      one.isSlow = true;
      changed(one);
    }, SLOW);
    const answer = await write(sent.operation, one.kind, one.id, asked(sent), isLast);
    if (one.asking === sent) one.asking = undefined;
    // It is erased, or another history counts by now.
    if (isOver || one.sent !== sent) return;
    clearTimeout(one.slow);
    if (!answer || ("problems" in answer && one.isAgain && isAccess(answer.problems))) {
      // Without access nobody says what became of the first one either.
      [one.isAgain, one.stopped] = [true, answer ? "forbidden" : one.stopped];
      one.retry = setTimeout(() => turns.take(one), retryAfter(++one.failures));
      return changed(one);
    }
    [one.failures, one.isSlow, one.isAgain, one.stopped] = [0, false, false, undefined];
    if ("version" in answer) {
      const { revision, mark, version, conflicts } = answer;
      one.answer = { version, conflicts };
      if (one.refused)
        one.refused = without(one.refused, (field) => field in sent.fields && !!sent.fields[field]);
      if (revision && mark) store.rely({ revision, mark });
      ended(sent.operation, mark, answer.joined);
      const { adds } = one;
      one.adds = undefined;
      if (adds) store.reread(one.id);
      changed(one);
      if (JSON.stringify(adds) !== JSON.stringify(sent.adds))
        spokeSince({ kind: one.kind, id: one.id }, adds!);
      fold(one);
      if (one.answer) store.reread(one.id);
      return;
    }
    refuse(one, sent, answer.problems);
  }
  function refuse(
    one: Writing,
    { operation, fields, adds, version }: Sending,
    problems: FieldProblem[],
  ) {
    one.sent = one.last = undefined;
    ended(operation);
    // The words count more than whom they are about, who can be gone by now.
    const beside = problems.filter(({ field }) => field && adds && field in adds);
    if (one.adds && beside.length) {
      // Whoever was erased may not come back with the words, so somebody looks first. If all of them
      // are there, it is refused for something else.
      if (!one.isChecked) {
        one.isChecked = true;
        return check(one);
      }
      one.adds = without(one.adds, (field) => beside.some((problem) => problem.field === field));
      changed(one);
      return onward(one);
    }
    if (problems.some(({ problem }) => problem === "operation_reused")) {
      // It arrived, and somebody was erased since. That took along what became of it, so what the
      // server has now has to tell, or that the record is gone as well.
      const said = one.adds;
      one.adds = undefined;
      [one.sent, one.isLook] = [{ operation, fields }, true];
      one.answer = { version: one.version };
      store.reread(one.id);
      changed(one);
      if (said && JSON.stringify(said) !== JSON.stringify(adds))
        spokeSince({ kind: one.kind, id: one.id }, said);
      return;
    }
    const inFields = problems.filter(({ field }) => field && field in fields);
    for (const { field, problem } of inFields)
      if (problem === "changed") one.least = one.version + 1;
      else if (problem === "erased")
        // This page can have read it without them before it sent what was older.
        [one.isLook, one.least] = [true, (version ?? one.version) + 1];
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
  /**
   * Hear of what was there before a reload, a new start of the browser or the end of another window.
   * What was on its way then is asked about first.
   */
  function load() {
    deaf = kept.watch({
      take,
      lost: (id) => {
        for (const one of id === undefined ? [...all.values()] : [all.get(id)])
          if (one && isDirty(one)) lose(one);
      },
    });
  }
  /** Go on with one that nobody has open any more. */
  function take(one: KeptWriting, moved: () => void) {
    const known = all.get(one.id);
    // First what they write here. The other one is put together with it on the server.
    if (known && (isDirty(known) || known.adds)) return false;
    const made = known ?? begin(one.kind, one.id);
    if (!put(made, one.own)) return false;
    moved();
    Object.assign(made, one, {
      on: made.on ?? one.on,
      ...{ failures: one.sent ? 1 : 0, isAgain: !!one.sent, isBack: !one.isGone },
    });
    made.isOwn = made.isNew = !!one.adds;
    made.answer = made.stopped = made.last = undefined;
    if (one.isGone) made.hands.clear();
    keep(made);
    changed(made);
    show();
    if (made.adds) store.load();
    else store.reread(one.id);
    turns.take(made);
    return true;
  }
  /** Each in its turn, so that many that waited do not all go out at once. */
  const turns = createTurns<Writing>((one) => {
    if (isOver || all.get(one.id) !== one) return;
    if (one.adds && (one.isBack || one.failures)) check(one);
    else if (one.sent) {
      if (!one.asking && !one.answer) void ask(one);
    } else if (one.isBack) fold(one);
    else onward(one);
  });
  const { check, checked } = createCheck({ store, rules, changed, show, ended, ask, onward });
  const places = createPlaces({ all, said, told, changed });
  return {
    ...places.parts,
    /** Add one that was written in a window of its own. */
    add: createAdd({ all, said, told, kept, begin, changed, keep, check, recount }),
    ...createChoices({ all, rules, pull, put, changed, send }),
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
      turns.hurry(one);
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
    state,
    watch: told.watch,
    /** Another version of a record was read, or that there is none. */
    read(id: string) {
      for (const one of all.values()) if (one.checks?.includes(id)) checked(one);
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
          turns.take(one);
          continue;
        }
        one.isBack = one.isLook = false;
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
        if (one.sent && one.failures && !one.asking && !one.answer) turns.take(one);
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
    /** Whether something would go with this page, because the browser has no room for it. */
    isAtRisk() {
      for (const one of [...all.values()]) {
        pull(one);
        keep(one);
      }
      return [...all.values()].some((one) => one.isOnlyHere);
    },
    /** Nothing is sent any more. What the server does not have stays where it is kept. */
    end() {
      for (const one of [...all.values()]) {
        pull(one);
        keep(one);
        [one.rest, one.retry, one.slow, one.takes, one.stores].forEach(clearTimeout);
      }
      isOver = true;
      turns.end();
      deaf?.();
      hide?.();
    },
  };
}
