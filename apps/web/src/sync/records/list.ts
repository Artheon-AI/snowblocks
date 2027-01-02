import type { components } from "@snowblocks/api-client";

import type { Day } from "@/lib/days";
import type { Hands } from "@/lib/hands";
import { createGate, type Missing } from "./missing";
import { earlier, type DayOfList } from "./new-day";
import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Named, Query, Requests } from "./types";

export type Listed = {
  /** The IDs that are known, in their order. */
  ids: string[];
  /** How many there are altogether. Missing until the first answer. */
  count?: number;
  /** Nobody knows yet what is in it. It is empty when `count` is 0. */
  isReading: boolean;
  /** The last request for it was not answered. */
  failed: boolean;
  /** It asks for this, which is not there. Then it has no records, and nobody asks for them. */
  missing?: Missing[];
  /** Only the first rows are here, and the IDs behind them are on their way. */
  isBeginning: boolean;
  /** Another order or count is here and waits until nobody holds this one, or until `renew`. */
  isWaiting: boolean;
  /** What all of them are worth together, for a kind that is worth money. */
  sums?: Sums | undefined;
  /** How many are on which side of today, for a list that asks for it. They stand in this order. */
  days?: Days | undefined;
  /** How many there are of the kind and who added them, for a list that asks for it. */
  overall?: Overall | undefined;
  /** What the line about a record says, where that is not its first words. */
  lines?: Lines | undefined;
};
export type Overall = components["schemas"]["AllRecords"];
type Lines = Record<string, string>;
export type Days = components["schemas"]["RecordDays"];
type Side = keyof Days;
const sides: Side[] = ["before", "today", "after", "without"];
/** On which side of today each of these stands. */
function sidesOf(ids: string[], days: Days) {
  const all = new Map<string, Side>();
  let from = 0;
  for (const side of sides) {
    for (const id of ids.slice(from, from + days[side])) all.set(id, side);
    from += days[side];
  }
  return all;
}
export type Sums = components["schemas"]["RecordSums"];
/** What says the same stays the same object, so nothing is drawn again for it. */
const same = <T>(next: T, now: T) => (JSON.stringify(next) === JSON.stringify(now) ? now : next);
/** The same list has the same text, however somebody asks for it. */
export function plainQuery(query: Query): Query {
  const { kind, sort, where, any, search, shown, trash, by_day, count_only, limit } = query;
  const { by: writer, overall, lines } = query;
  const named = query.named?.trim();
  const text = search?.trim();
  const by = (sort ?? []).map(({ field, descending }) => ({ field, descending: !!descending }));
  // By name alone is how it is without an order. Several can have the same one, or none.
  const isByName = by.length === 1 && by[0]!.field === "name" && !by[0]!.descending;
  return {
    kind,
    ...(by.length && !isByName && { sort: by }),
    ...(where?.length && { where }),
    ...(any?.length && { any }),
    ...(text && { search: text }),
    ...(named && { named }),
    ...(text && shown && { shown }),
    ...(trash && { trash }),
    ...(by_day && { by_day }),
    ...(count_only && { count_only }),
    ...(limit && { limit }),
    ...(writer && { by: { person: writer.person, ...(writer.agent && { agent: writer.agent }) } }),
    ...(overall && { overall }),
    ...(lines && { lines }),
  };
}
/** Why somebody holds a list, for the night in which its day ends. */
export type Hold = {
  /** Something is open or ticked in it. */
  isFirm?: boolean;
  /** Their cell is in this row, and the keys would change another one if it went. */
  id?: string | undefined;
};
/** So close to the last known ID the next ones are asked for. */
const NEAR = 500;
/** So many records can be asked for at once. */
const MOST = 100;
type Found = {
  ids: string[];
  count: number;
  next: string | undefined;
  days?: Days | undefined;
  /** The day for which it stands so, if a day decided anything. */
  day: Day | undefined;
  /** The day for which the server worked it out. The page can have gone on from there. */
  said: Day | undefined;
  overall?: Overall | undefined;
};

/**
 * One list of records, by what it asks for. It has the order and not the records, which are in
 * the store. The database makes it, and it runs again after a record changed of a kind that the
 * answer says it depends on.
 */
export function createList(
  query: Query,
  {
    requests,
    store,
    day,
    missing,
  }: {
    requests: Pick<Requests, "list" | "ids" | "read">;
    store: Store;
    day: DayOfList;
    missing: () => Missing[];
  },
) {
  const { tell, watch } = createTold();
  const told = () => tell("list");
  const nothing: Listed = {
    ids: [],
    isReading: true,
    isBeginning: false,
    failed: false,
    isWaiting: false,
  };
  let now = nothing;
  /** The kinds whose records decide what is in it. Until the first answer it can be any. */
  let needs: string[] | undefined;
  /** Where the next IDs begin. */
  let next: string | undefined;
  /** What came while the order had to stay as it is. */
  let waiting: Found | undefined;
  const holds = new Set<Hold>();
  /** The day for which it stands so, and the one that the last answer was for. */
  let [shownFor, saidFor] = [undefined, undefined] as (Day | undefined)[];
  /** Up to this place somebody looks. */
  let far = 0;
  /** Rows that this person took out, by the one that stood before each. */
  const out = new Map<string, string | undefined>();
  /** On which side of today those stood. */
  const sideOf = new Map<string, Side>();
  /**
   * Rows that are on their way out because this person finished or deleted them. No answer shows
   * them, until one that was asked for after the server took that.
   */
  const leaving = new Map<string, { isTaken: boolean }>();
  /** Records that this person added, until they are in it. */
  const added = new Set<string>();
  /** Those whose lines are known, or are on their way. */
  let described = new Set<string>();
  /** Those about which the server said that, or could not. */
  let answered = new Set<string>();
  /** Whoever asked for the order of now, until it runs, and then until it is here. */
  const asking: (() => void)[] = [];
  const answering: (() => void)[] = [];

  function set(change: Partial<Listed>) {
    now = { ...now, ...change };
    now.isReading = now.count === undefined && !now.failed;
    told();
  }
  /**
   * Those that this person added stand behind the row that they follow in the new order, also while
   * the others stay where they are.
   */
  function letIn(found: Found) {
    if (!added.size) return;
    const known = new Set(now.ids);
    const behind = new Map<string | undefined, string[]>();
    let last: string | undefined;
    for (const id of found.ids) {
      if (known.has(id)) last = id;
      else if (added.has(id)) behind.set(last, [...(behind.get(last) ?? []), id]);
      if (added.delete(id) && !added.size) break;
    }
    if (!behind.size) return;
    if (found.days)
      sidesOf(found.ids, found.days).forEach((side, id) => !known.has(id) && sideOf.set(id, side));
    const ids = [undefined, ...now.ids].flatMap((id) => [
      ...(id === undefined ? [] : [id]),
      ...(behind.get(id) ?? []),
    ]);
    set({ ids, count: now.count! + ids.length - now.ids.length, days: daysOf(ids), ...ofAll(ids) });
  }
  /** What this person adds, deletes or takes back is one more or less of all as well. */
  function ofAll(ids: string[]): Pick<Listed, "overall"> {
    const { overall } = now;
    if (!overall) return {};
    return { overall: { ...overall, count: overall.count + ids.length - now.ids.length } };
  }
  /** How many are on which side of today once these are in it. */
  function daysOf(ids: string[]) {
    if (!now.days) return undefined;
    const [days, next] = [{ ...now.days }, new Set(ids)];
    const before = sidesOf(now.ids, now.days);
    before.forEach((side, id) => {
      if (next.has(id)) return;
      sideOf.set(id, side);
      days[side]--;
    });
    const known = new Set(now.ids);
    for (const id of ids) {
      const side = known.has(id) ? undefined : sideOf.get(id);
      if (side) days[side]++;
    }
    return days;
  }
  /** An answer without the rows that are on their way out. */
  function withoutLeaving(found: Found): Found {
    if (!found.ids.some((id) => leaving.has(id))) return found;
    const ids = found.ids.filter((id) => !leaving.has(id));
    const count = found.count - found.ids.length + ids.length;
    if (!found.days) return { ...found, ids, count };
    const days = { ...found.days };
    sidesOf(found.ids, found.days).forEach((side, id) => leaving.has(id) && days[side]--);
    return { ...found, ids, count, days };
  }
  const dayOf = (id: string | undefined) =>
    id === undefined
      ? undefined
      : ((store.get(id) as Record<string, unknown> | undefined)?.[query.sort![0]!.field] as
          | Day
          | undefined);
  /**
   * The same rows on the day that it is now. They stand in the order of their days, so only the
   * borders move. A row that was not read yet stays among the later ones until the server says it.
   */
  function onToday(found: Found): Found {
    const { days, day: before, ids } = found;
    const now = day.today();
    if (!days || !before || !now || now <= before) return found;
    const from = days.before + days.today;
    let [late, due] = [0, 0];
    for (let at = 0; at < days.after && from + at < ids.length; at++) {
      const its = dayOf(ids[from + at]);
      if (!its) continue;
      if (its > now) break;
      due = at + 1;
      if (its < now) late = at + 1;
    }
    const next = { before: from + late, today: due - late, after: days.after - due };
    return { ...found, day: now, days: { ...days, ...next } };
  }
  /** Whether it is of another day than what is here. */
  const isOfOtherDay = (found: Found) =>
    now.count !== undefined && !!found.day && !!shownFor && found.day !== shownFor;
  function apply(answer: Found, isWanted = false) {
    const found = onToday(withoutLeaving(answer));
    const isOther = isOfOtherDay(found);
    const isAsked = isWanted || (!holds.size && !(isOther && day.isPointing()));
    if (!isAsked && now.count !== undefined) letIn(found);
    // Of two that are the same as far as both are known, the longer one says more.
    const [known, isLonger] = [now.ids, found.ids.length > now.ids.length];
    const isSame =
      found.count === now.count &&
      sides.every((side) => found.days?.[side] === now.days?.[side]) &&
      (isLonger ? known : found.ids).every((id, at) => id === (isLonger ? found.ids : known)[at]);
    if (!isAsked && !isSame && now.count !== undefined) {
      waiting = found;
      if (isOther) day.waits();
      return set({ isWaiting: true });
    }
    waiting = undefined;
    shownFor = found.day;
    // How many there are of all belongs to this count, and to no later one.
    const overall = same(found.overall, now.overall);
    if (isSame && !isLonger) return set({ overall, isWaiting: false });
    next = found.next;
    set({ ids: found.ids, count: found.count, days: found.days, overall, isWaiting: false });
  }
  const gate = createGate<Listed>(
    missing,
    (missing) => ({ ...nothing, isReading: false, missing }),
    (isOpen) => {
      if (isOpen) runner.restart();
      told();
    },
  );
  const runner = createRunner({
    ...{ store, isAllowed: gate.isOpen },
    read,
    done(found: Found | undefined) {
      now = { ...now, isBeginning: false };
      const isAsked = answering.length > 0;
      // Without an answer they get what is here already.
      const best = found ?? (isAsked ? waiting : undefined);
      if (found) saidFor = found.said;
      if (best) apply(best, isAsked);
      if (found) day.answered(saidFor);
      if (now.failed || !found) set({ failed: !found });
      for (const go of answering.splice(0)) go();
      if (runner.isShown()) void more();
    },
  });
  /** The first rows with the count, and then as many IDs as are known now. */
  async function read(isLate: () => boolean) {
    answering.push(...asking.splice(0));
    const taken = [...leaving].filter(([, { isTaken }]) => isTaken);
    const first = await requests.list(query);
    if (!first) return first;
    if (isLate()) return undefined;
    // The server knew that they are out, so whoever is in it now came back since.
    for (const [id, one] of taken) if (leaving.get(id) === one) leaving.delete(id);
    store.take(first);
    needs = first.depends_on;
    const sums = first.sums ?? undefined;
    if (JSON.stringify(sums) !== JSON.stringify(now.sums)) set({ sums });
    if (query.lines) {
      const ids = first.records.map(({ id }) => id);
      described = new Set(ids);
      answered = new Set(ids);
      learn(ids, first.lines);
    }
    const { count } = first;
    let found: Found = {
      ...{ ids: first.records.map((r) => r.id), count },
      // Nobody goes on from a few.
      next: (!query.limit && first.next) || undefined,
      days: first.days ?? undefined,
      overall: first.overall ?? undefined,
      ...{ day: first.for_day ?? undefined, said: first.for_day ?? undefined },
    };
    // Somebody waits for the first rows, and the IDs only say how it goes on.
    if (now.count === undefined) {
      now = { ...now, isBeginning: !!found.next };
      apply(found);
      // They typed on, and want the IDs of another list. This one goes on when they come back.
      if (!runner.isShown()) return found;
    }
    const known = now.ids.length;
    do {
      const more = await rest(found, isLate);
      if (!more) return more;
      found = more;
    } while (found.next && found.ids.length < known);
    return found;
  }
  /** These have these lines now. One without a line begins with its first words. */
  function learn(ids: string[], lines: Lines = {}) {
    const next = { ...now.lines };
    for (const id of ids) {
      delete next[id];
      if (lines[id] !== undefined) next[id] = lines[id];
    }
    set({ lines: next });
  }
  /** Ask for the lines about those that somebody is about to see. It brings their records too. */
  async function describe(ids: string[]) {
    const those = ids.filter((id) => !described.has(id)).slice(0, MOST);
    if (!query.lines || !those.length) return;
    const asked = described;
    those.forEach((id) => asked.add(id));
    const answer = await requests.read(those, true, query.search ?? "");
    // It ran again meanwhile, and whoever looks asks again after that.
    if (asked !== described) return;
    if (answer) store.take(answer, those);
    those.forEach((id) => answered.add(id));
    if (answer) learn(those, answer.lines);
    else told();
  }
  async function rest(known: Found, isLate: () => boolean): Promise<Found | null | undefined> {
    if (!known.next) return known;
    const more = await requests.ids(query, known.next);
    if (!more) return more;
    if (isLate()) return undefined;
    store.shows(more);
    // A record that moved meanwhile can be in both.
    const ids = [...new Set([...known.ids, ...more.ids])];
    const next = more.next ?? undefined;
    // The count is from another moment. Once every ID is here they say it themselves.
    const count = next ? known.count : ids.length;
    // A day can begin between two answers, and then the first one is of the day before.
    return { ...known, ids, next, count, said: earlier(known.said, more.for_day) };
  }

  /**
   * The IDs up to where somebody looks. An order that is held goes on too, because its cursor
   * names a row and not a place.
   */
  async function more() {
    while (next && far >= now.ids.length - NEAR) {
      const { ids, days } = now;
      const known = { ids, count: now.count!, next, days, day: shownFor, said: saidFor };
      let isHere = false;
      await runner.more(
        (isLate) => rest(known, isLate),
        (answer) => {
          if (!answer) return set({ failed: true });
          isHere = true;
          next = answer.next;
          saidFor = answer.said;
          day.answered(saidFor);
          const ids = answer.ids.filter((id) => !leaving.has(id));
          set({ ids, count: next ? answer.count : ids.length });
        },
      );
      // Nobody answered, or it runs now and goes on after that.
      if (!isHere) return;
    }
  }
  /** Somebody looks at the row at this place. */
  function reach(at: number) {
    far = at;
    return more();
  }

  /** This is the order and the count as they are, and what came meanwhile can say the same now. */
  function change(ids: string[]) {
    set({ ids, count: now.count! + ids.length - now.ids.length, days: daysOf(ids), ...ofAll(ids) });
    if (waiting) apply(waiting);
  }
  /** This person deleted these. Their rows go, also while the others are held. */
  function takeOut(gone: string[]) {
    const [all, those] = [now.ids, new Set(gone)];
    if (now.count === undefined || !all.some((id) => those.has(id))) return;
    all.forEach((id, at) => those.has(id) && out.set(id, all[at - 1]));
    change(all.filter((id) => !those.has(id)));
  }
  /** They took that back. The rows stand again where they were, if somebody still knows where. */
  function putBack(those: string[]) {
    those.forEach((id) => leaving.delete(id));
    const back = new Set(those.filter((id) => out.has(id) && !now.ids.includes(id)));
    if (now.count === undefined || !back.size) return;
    /** Which ones belong behind a row. The one before can be out as well. */
    const behind = new Map<string | undefined, string[]>();
    const known = new Set(now.ids);
    for (const id of out.keys()) {
      if (!back.has(id)) continue;
      let before = out.get(id);
      while (before !== undefined && !known.has(before) && !back.has(before) && out.has(before))
        before = out.get(before);
      behind.set(before, [...(behind.get(before) ?? []), id]);
    }
    const ids: string[] = [];
    const place = (id: string | undefined) => {
      if (id !== undefined) ids.push(id);
      for (const next of behind.get(id) ?? []) place(next);
    };
    place(undefined);
    now.ids.forEach(place);
    back.forEach((id) => out.delete(id));
    change(ids);
  }

  /** This person is about to do something after which these are in it no more. They go at once. */
  function leave(ids: string[]) {
    ids.forEach((id) => leaving.set(id, { isTaken: false }));
    takeOut(ids);
  }
  /** The server took that. */
  function taken(ids: string[]) {
    for (const id of ids) if (leaving.has(id)) leaving.set(id, { isTaken: true });
  }

  /** This person added these. Whether they belong in it is for the next answer to say. */
  function admit(ids: string[]) {
    ids.forEach((id) => added.add(id));
    if (waiting) apply(waiting);
  }

  const renew = () =>
    new Promise<void>((done) => {
      asking.push(done);
      runner.restart();
    });

  return {
    kind: query.kind,
    query,
    admit,
    /** They look for one like those in it where they typed it, so nobody waits for the next pause. */
    added(those: Named[]) {
      admit(those.map(({ id }) => id));
      if (those.some(({ kind }) => kind === query.kind)) runner.restart();
    },
    takeOut,
    putBack,
    leave,
    taken,
    /** Something that this person did changed what is in it, so nobody waits for the next pause. */
    refresh: () => runner.restart(),
    get: () => gate.shown() ?? now,
    fieldsChanged: gate.look,
    watch: (changed: () => void) => watch("list", changed),
    /** Follow it while somebody looks at it. */
    show() {
      const leave = runner.show();
      void reach(0);
      return leave;
    },
    isShown: runner.isShown,
    /**
     * Keep the order and the count as they are, until the returned function is called. What a
     * record says still changes, and `isWaiting` says that there is another order.
     */
    hold(hold: Hold = {}) {
      const own = { ...hold };
      holds.add(own);
      return () => {
        holds.delete(own);
        if (!holds.size && waiting) apply(waiting);
      };
    },
    forDay: () => saidFor,
    askAgain: () => runner.hear(),
    /** Another day began, and the rows that are here say on which side of it they stand. */
    dayBegan() {
      if (!now.days || !shownFor) return;
      // What comes back later stands on the side of now.
      sideOf.forEach((side, id) => {
        const [its, today] = [dayOf(id), day.today()!];
        if (side === "without" || !its) return;
        sideOf.set(id, its < today ? "before" : its === today ? "today" : "after");
      });
      const { ids, days } = now;
      apply(waiting ?? { ids, count: now.count!, next, days, day: shownFor, said: saidFor });
    },
    /**
     * Rows of another day wait like all others while somebody works here. Whoever went away finds
     * them in the morning, unless that would take away what they left there.
     */
    turn(hands: Hands) {
      if (!waiting || !isOfOtherDay(waiting)) return true;
      const { ids } = waiting;
      const isKept = ({ isFirm, id }: Hold) => isFirm || (id !== undefined && !ids.includes(id));
      if ([...holds].some(isKept) || !(holds.size ? hands.areOff() : hands.rest())) return false;
      apply(waiting, true);
      return true;
    },
    /** They ask for the order of now, also while they hold this one. Done once it is here. */
    renew,
    /**
     * This person moved many of them to the trash or back, so the order of now is theirs. Only
     * what they have open keeps the one that is here.
     */
    settle() {
      if ([...holds].some(({ isFirm }) => isFirm)) return runner.restart();
      void renew();
    },
    reach,
    describe,
    /** Whether the line about it was asked for, and its record came with that or did not come. */
    isAnswered: (id: string) => answered.has(id),
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (!needs || kinds.some((kind) => needs!.includes(kind))) runner.hear();
    },
    reached: runner.reached,
    /** Somebody does not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      [next, waiting, needs, far] = [undefined, undefined, undefined, 0];
      shownFor = saidFor = undefined;
      for (const all of [out, sideOf, leaving, added]) all.clear();
      now = nothing;
      told();
      runner.restart();
    },
  };
}
export type List = ReturnType<typeof createList>;
