import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Query, Requests } from "./types";

export type Listed = {
  /** The IDs that are known, in their order. */
  ids: string[];
  /** How many there are altogether. Missing until the first answer. */
  count?: number;
  /** The last request for it was not answered. */
  failed: boolean;
};
/** So close to the last known ID the next ones are asked for. */
const NEAR = 500;
type Found = { ids: string[]; count: number; next: string | undefined };

/**
 * One list of records, by what it asks for. It has the order and not the records, which are in
 * the store. The database makes it, and it runs again after a record of its kind changed.
 */
export function createList(
  query: Query,
  { requests, store }: { requests: Pick<Requests, "list" | "ids">; store: Store },
) {
  const { tell, watch } = createTold();
  const told = () => tell("list");
  let now: Listed = { ids: [], failed: false };
  /** Where the next IDs begin. */
  let next: string | undefined;
  /** What came while the order had to stay as it is. */
  let waiting: Found | undefined;
  let holding = 0;

  function set(change: Partial<Listed>) {
    now = { ...now, ...change };
    told();
  }
  function apply(found: Found) {
    if (holding && now.count !== undefined) return void (waiting = found);
    waiting = undefined;
    next = found.next;
    set({ ids: found.ids, count: found.count });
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
    const { count } = first;
    let found: Found = {
      ...{ ids: first.records.map((r) => r.id), count },
      next: first.next ?? undefined,
    };
    // Somebody waits for the first rows, and the IDs only say how it goes on.
    if (now.count === undefined) apply(found);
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

  return {
    get: () => now,
    watch: (changed: () => void) => watch("list", changed),
    /** Follow it while somebody looks at it. */
    show: () => runner.show(),
    /** Keep the order and the count as they are, until the returned function is called. */
    hold() {
      holding++;
      return () => {
        if (--holding || !waiting) return;
        apply(waiting);
      };
    },
    /** Somebody looks at the row at this place. */
    async reach(at: number) {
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
    },
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (kinds.includes(query.kind)) runner.hear();
    },
    /** Do not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      [next, waiting] = [undefined, undefined];
      now = { ids: [], failed: false };
      told();
      runner.restart();
    },
  };
}
export type List = ReturnType<typeof createList>;
