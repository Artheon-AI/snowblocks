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
  /** Another order is here and waits until nobody holds this one, or until `renew`. */
  isWaiting: boolean;
};
/** The same list has the same text, however somebody asks for it. */
export function plainQuery({ kind, sort, where, search }: Query): Query {
  const [text, isByName] = [search?.trim(), sort?.field === "name" && !sort.descending];
  return {
    kind,
    ...(sort && !isByName && { sort: { field: sort.field, descending: !!sort.descending } }),
    ...(where?.length && { where }),
    ...(text && { search: text }),
  };
}
/** So close to the last known ID the next ones are asked for. */
const NEAR = 500;
type Found = { ids: string[]; count: number; next: string | undefined };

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
  const nothing: Listed = { ids: [], isReading: true, failed: false, isWaiting: false };
  let now = nothing;
  /** The kinds whose records decide what is in it. Until the first answer it can be any. */
  let needs: string[] | undefined;
  /** Where the next IDs begin. */
  let next: string | undefined;
  /** What came while the order had to stay as it is. */
  let waiting: Found | undefined;
  let holding = 0;

  function set(change: Partial<Listed>) {
    now = { ...now, ...change };
    now.isReading = now.count === undefined && !now.failed;
    told();
  }
  function apply(found: Found, isAsked = !holding) {
    const isSame =
      found.ids.length === now.ids.length && found.ids.every((id, at) => id === now.ids[at]);
    if (!isAsked && !isSame && now.count !== undefined) {
      waiting = found;
      return set({ isWaiting: true });
    }
    waiting = undefined;
    next = found.next;
    set({ ids: isSame ? now.ids : found.ids, count: found.count, isWaiting: false });
  }
  const runner = createRunner({
    store,
    read,
    done(found: Found | undefined) {
      if (found) apply(found);
      if (now.failed || !found) set({ failed: !found });
    },
  });
  /** The first rows with the count, and then as many IDs as are known now. */
  async function read(isLate: () => boolean) {
    const first = await requests.list(query);
    if (!first || isLate()) return undefined;
    store.take(first);
    needs = first.depends_on;
    const { count } = first;
    let found: Found = {
      ...{ ids: first.records.map((r) => r.id), count },
      next: first.next ?? undefined,
    };
    // Somebody waits for the first rows, and the IDs only say how it goes on.
    if (now.count === undefined) {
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

  /** Somebody looks at the row at this place. */
  async function reach(at: number) {
    if (waiting || !next || at < now.ids.length - NEAR) return;
    const known = { ids: now.ids, count: now.count!, next };
    await runner.more(
      (isLate) => rest(known, isLate),
      (more) => {
        if (!more) return;
        next = more.next;
        set({ ids: more.ids, count: more.count });
      },
    );
  }

  return {
    query,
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
    /** They ask for the order that waits, also while they hold this one. */
    renew() {
      if (waiting) apply(waiting, true);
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
      [next, waiting, needs] = [undefined, undefined, undefined];
      now = nothing;
      told();
      runner.restart();
    },
  };
}
export type List = ReturnType<typeof createList>;
