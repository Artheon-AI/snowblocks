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
  /** Somebody went on behind the first ones, and still looks at them. */
  let wantsAll = false;

  const set = (change: Partial<Found>) => {
    now = { ...now, ...change };
    tell("hits");
  };
  const runner = createRunner<Known>({
    store,
    async read(isLate) {
      const first = await read(isLate);
      return first && wantsAll ? rest(isLate, first) : first;
    },
    done,
  });
  function done(found: Known | undefined) {
    if (!found) return set({ failed: true });
    next = found.next;
    set({ hits: found.hits, count: found.count, failed: false });
  }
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
  /** What comes behind these, to the end. */
  async function rest(isLate: () => boolean, known: Known): Promise<Known | undefined> {
    while (known.next) {
      const more = await read(isLate, known);
      if (!more) return undefined;
      known = more;
    }
    // A record that moved meanwhile can be in two answers. Whoever has all of them counts them.
    const hits = [
      ...new Map(known.hits.map((hit) => [`${hit.id} ${String(hit.at)}`, hit])).values(),
    ];
    return { hits, count: hits.length, next: undefined };
  }
  /** Read whatever is missing. Done once it is here, or once nobody answered. */
  async function all() {
    wantsAll = true;
    const known: Known = { hits: now.hits, count: now.count ?? 0, next };
    await runner.more((isLate) => rest(isLate, known), done);
  }
  return {
    kind: query.kind,
    query,
    get: () => now,
    watch: (changed: () => void) => watch("hits", changed),
    show() {
      const leave = runner.show();
      return () => {
        leave();
        // Whoever comes back begins with the first ones.
        if (!runner.isShown()) wantsAll = false;
      };
    },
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
