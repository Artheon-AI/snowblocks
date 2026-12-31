import type { components } from "@snowblocks/api-client";

import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Query, Requests } from "./types";

export type Listed = {
  /** The IDs that are known, in their order. */
  ids: string[];
  /** How many there are altogether. Missing until the first answer. */
  count?: number;
  /** Nobody knows yet what is in it. It is empty when `count` is 0. */
  isReading: boolean;
  /** The last request for it was not answered. */
  failed: boolean;
  /** Only the first rows are here, and the IDs behind them are on their way. */
  isBeginning: boolean;
  /** Another order or count is here and waits until nobody holds this one, or until `renew`. */
  isWaiting: boolean;
  /** What all of them are worth together, for a kind that is worth money. */
  sums?: Sums | undefined;
};
export type Sums = components["schemas"]["RecordSums"];
/** The same list has the same text, however somebody asks for it. */
export function plainQuery({ kind, sort, where, any, search, shown, trash }: Query): Query {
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
    ...(text && shown && { shown }),
    ...(trash && { trash }),
  };
}
/** So close to the last known ID the next ones are asked for. */
const NEAR = 500;
type Found = {
  ids: string[];
  count: number;
  next: string | undefined;
};

/**
 * One list of records, by what it asks for. It has the order and not the records, which are in
 * the store. The database makes it, and it runs again after a record changed of a kind that the
 * answer says it depends on.
 */
export function createList(
  query: Query,
  { requests, store }: { requests: Pick<Requests, "list" | "ids">; store: Store },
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
  let holding = 0;
  /** Up to this place somebody looks. */
  let far = 0;
  /** Rows that this person took out, by the one that stood before each. */
  const out = new Map<string, string | undefined>();
  /** Records that this person added, until they are in it. */
  const added = new Set<string>();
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
    const ids = [undefined, ...now.ids].flatMap((id) => [
      ...(id === undefined ? [] : [id]),
      ...(behind.get(id) ?? []),
    ]);
    set({ ids, count: now.count! + ids.length - now.ids.length });
  }
  function apply(found: Found, isAsked = !holding) {
    if (!isAsked && now.count !== undefined) letIn(found);
    // Of two that are the same as far as both are known, the longer one says more.
    const [known, isLonger] = [now.ids, found.ids.length > now.ids.length];
    const isSame =
      found.count === now.count &&
      (isLonger ? known : found.ids).every((id, at) => id === (isLonger ? found.ids : known)[at]);
    if (!isAsked && !isSame && now.count !== undefined) {
      waiting = found;
      return set({ isWaiting: true });
    }
    waiting = undefined;
    if (isSame && !isLonger) return set({ isWaiting: false });
    next = found.next;
    set({ ids: found.ids, count: found.count, isWaiting: false });
  }
  const runner = createRunner({
    store,
    read,
    done(found: Found | undefined) {
      now = { ...now, isBeginning: false };
      const isAsked = answering.length > 0;
      // Without an answer they get what is here already.
      const best = found ?? (isAsked ? waiting : undefined);
      if (best) apply(best, isAsked || !holding);
      if (now.failed || !found) set({ failed: !found });
      for (const go of answering.splice(0)) go();
      if (runner.isShown()) void more();
    },
  });
  /** The first rows with the count, and then as many IDs as are known now. */
  async function read(isLate: () => boolean) {
    answering.push(...asking.splice(0));
    const first = await requests.list(query);
    if (!first || isLate()) return undefined;
    store.take(first);
    needs = first.depends_on;
    const sums = first.sums ?? undefined;
    if (JSON.stringify(sums) !== JSON.stringify(now.sums)) set({ sums });
    const { count } = first;
    let found: Found = {
      ...{ ids: first.records.map((r) => r.id), count },
      next: first.next ?? undefined,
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
      if (!more) return undefined;
      found = more;
    } while (found.next && found.ids.length < known);
    return found;
  }
  async function rest(known: Found, isLate: () => boolean): Promise<Found | undefined> {
    if (!known.next) return known;
    const more = await requests.ids(query, known.next);
    // A record that moved meanwhile can be in both.
    if (!more || isLate()) return undefined;
    store.rely(more);
    const ids = [...new Set([...known.ids, ...more.ids])];
    const next = more.next ?? undefined;
    // The count is from another moment. Once every ID is here they say it themselves.
    return { ids, next, count: next ? known.count : ids.length };
  }

  /**
   * The IDs up to where somebody looks. An order that is held goes on too, because its cursor
   * names a row and not a place.
   */
  async function more() {
    while (next && far >= now.ids.length - NEAR) {
      const known = { ids: now.ids, count: now.count!, next };
      let isHere = false;
      await runner.more(
        (isLate) => rest(known, isLate),
        (found) => {
          if (!found) return set({ failed: true });
          isHere = true;
          next = found.next;
          set({ ids: found.ids, count: found.count });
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
    set({ ids, count: now.count! + ids.length - now.ids.length });
    if (waiting) apply(waiting, false);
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

  /** This person added these. Whether they belong in it is for the next answer to say. */
  function admit(ids: string[]) {
    ids.forEach((id) => added.add(id));
    if (waiting) apply(waiting);
  }

  return {
    kind: query.kind,
    query,
    admit,
    takeOut,
    putBack,
    get: () => now,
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
    hold() {
      holding++;
      return () => {
        if (--holding || !waiting) return;
        apply(waiting);
      };
    },
    /** They ask for the order of now, also while they hold this one. Done once it is here. */
    renew() {
      return new Promise<void>((done) => {
        asking.push(done);
        runner.restart();
      });
    },
    reach,
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (!needs || kinds.some((kind) => needs!.includes(kind))) runner.hear();
    },
    /** Do not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      [next, waiting, needs, far] = [undefined, undefined, undefined, 0];
      out.clear();
      added.clear();
      now = nothing;
      told();
      runner.restart();
    },
  };
}
export type List = ReturnType<typeof createList>;
