import { retryAfter, type Store } from "./store";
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
/** At the earliest after so long the list runs again. */
const PAUSE = 2000;
/** So close to the last known ID the next ones are asked for. */
const NEAR = 500;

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
  let waiting: { ids: string[]; count: number; next: string | undefined } | undefined;
  let viewers = 0;
  let holding = 0;
  let isRunning = false;
  /** Something changed since it began to run. */
  let isOld = true;
  let failures = 0;
  /** Not to run before. A list that takes long runs less often. */
  let earliest = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function set(change: Partial<Listed>) {
    now = { ...now, ...change };
    told();
  }
  function apply(found: NonNullable<typeof waiting>) {
    if (holding && now.count !== undefined) return void (waiting = found);
    waiting = undefined;
    next = found.next;
    set({ ids: found.ids, count: found.count });
  }
  /** Run when it is time, if anybody looks at it. */
  function plan() {
    clearTimeout(timer);
    if (!viewers || !isOld || isRunning) return;
    timer = setTimeout(() => void run(), Math.max(0, earliest - performance.now()));
  }
  async function run() {
    const [began, started] = [store.history(), performance.now()];
    [isRunning, isOld] = [true, false];
    const found = await read(began);
    isRunning = false;
    // The database went back to a copy meanwhile.
    if (began !== store.history()) isOld = true;
    else if (found) {
      failures = 0;
      const ended = performance.now();
      earliest = ended + Math.max(PAUSE, 10 * (ended - started));
      apply(found);
      if (now.failed) set({ failed: false });
    } else {
      isOld = true;
      earliest = performance.now() + retryAfter(++failures);
      set({ failed: true });
    }
    plan();
  }
  /** The first rows with the count, and then as many IDs as are known now. */
  async function read(began: number) {
    const first = await requests.list(query);
    if (!first || began !== store.history()) return undefined;
    store.take(first);
    const { count } = first;
    let found = { ids: first.records.map((r) => r.id), count, next: first.next ?? undefined };
    // Somebody waits for the first rows, and the IDs only say how it goes on.
    if (now.count === undefined) apply(found);
    const known = now.ids.length;
    do {
      const more = await rest(found);
      if (!more || began !== store.history()) return undefined;
      found = more;
    } while (found.next && found.ids.length < known);
    return found;
  }
  async function rest(known: { ids: string[]; count: number; next: string | undefined }) {
    if (!known.next) return known;
    const began = store.history();
    const more = await requests.ids(query, known.next);
    // A record that moved meanwhile can be in both.
    if (!more || began !== store.history()) return undefined;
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
    show() {
      viewers++;
      plan();
      return () => {
        viewers--;
        plan();
      };
    },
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
      if (isRunning || waiting || !next || at < now.ids.length - NEAR) return;
      isRunning = true;
      const began = store.history();
      const more = await rest({ ids: now.ids, count: now.count!, next });
      isRunning = false;
      if (began !== store.history()) isOld = true;
      else if (more) {
        next = more.next;
        set({ ids: more.ids, count: more.count });
      }
      plan();
    },
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (!kinds.includes(query.kind)) return;
      isOld = true;
      plan();
    },
    /** Do not wait for the next attempt. */
    retry: () => {
      if (!now.failed) return;
      earliest = 0;
      plan();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      [next, waiting, isOld, earliest] = [undefined, undefined, true, 0];
      now = { ids: [], failed: false };
      told();
      plan();
    },
  };
}
export type List = ReturnType<typeof createList>;
