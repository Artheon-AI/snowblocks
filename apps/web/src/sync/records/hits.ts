import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Query, Requests } from "./types";

/** A cell in which the search stands: the record, and its place among the fields that are shown. */
export type Hit = { id: string; at: number };
export type Found = {
  /** In the order of the rows, and in a row from left to right. */
  hits: Hit[];
  /** How many cells there are altogether. Missing until the first answer. */
  count?: number;
  failed: boolean;
};
type Known = Required<Pick<Found, "hits" | "count">> & { next: string | undefined };

/**
 * Where a search stands in a table, for whoever goes from one place to the next. It has the first
 * ones, and all of them once somebody asks. It runs again after something changed, like a list.
 */
export function createHits(
  query: Query,
  { requests, store }: { requests: Pick<Requests, "hits">; store: Store },
) {
  const { tell, watch } = createTold();
  let now: Found = { hits: [], failed: false };
  let next: string | undefined;
  /** The kinds whose records decide it. Until the first answer it can be any. */
  let needs: string[] | undefined;
  /** Somebody went on behind the first ones. */
  let wantsAll = false;

  const set = (change: Partial<Found>) => {
    now = { ...now, ...change };
    tell("hits");
  };
  const runner = createRunner<Known>({
    store,
    read,
    done(found) {
      if (!found) return set({ failed: true });
      next = found.next;
      set({ hits: found.hits, count: found.count, failed: false });
      if (wantsAll) void all();
    },
  });
  async function read(isLate: () => boolean, before?: Known): Promise<Known | undefined> {
    const found = await requests.hits(query, before?.next);
    if (!found || isLate()) return undefined;
    store.rely(found);
    needs = found.depends_on;
    const hits = found.hits.flatMap(({ id, fields }) => fields.map((at) => ({ id, at })));
    return {
      hits: [...(before?.hits ?? []), ...hits],
      ...{ count: found.count, next: found.next ?? undefined },
    };
  }
  /** Read whatever is missing. Done once it is here, or once nobody answered. */
  async function all() {
    wantsAll = true;
    await runner.more(
      async (isLate) => {
        let known: Known = { hits: now.hits, count: now.count ?? 0, next };
        while (known.next) {
          const more = await read(isLate, known);
          if (!more) return undefined;
          known = more;
        }
        return known;
      },
      (found) => {
        if (!found) return set({ failed: true });
        next = undefined;
        // Something changed meanwhile, and whoever is here has all of them.
        set({ hits: found.hits, count: found.hits.length });
      },
    );
  }
  return {
    query,
    get: () => now,
    watch: (changed: () => void) => watch("hits", changed),
    show: () => runner.show(),
    isShown: () => runner.isShown(),
    all,
    hear(kinds: string[]) {
      if (!needs || kinds.some((kind) => needs!.includes(kind))) runner.hear();
    },
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      [next, needs, wantsAll] = [undefined, undefined, false];
      now = { hits: [], failed: false };
      tell("hits");
      runner.restart();
    },
  };
}
export type Hits = ReturnType<typeof createHits>;
