import type { Day } from "@/lib/days";
import { createGate, type Missing } from "./missing";
import { earlier, type DayOfList } from "./new-day";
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
type Known = Required<Pick<Found, "hits" | "count">> & {
  next: string | undefined;
  /** The day for which the server worked it out, if a day decided anything. */
  said: Day | undefined;
};

/**
 * Where a search stands in a table, for whoever goes from one place to the next. It has the first
 * ones, and all of them once somebody asks. It runs again after something changed, like a list.
 */
export function createHits(
  query: Query,
  {
    requests,
    store,
    day,
    missing,
  }: {
    requests: Pick<Requests, "hits">;
    store: Store;
    day: Pick<DayOfList, "answered">;
    missing: () => Missing[];
  },
) {
  const { tell, watch } = createTold();
  let now: Found = { hits: [], failed: false };
  let next: string | undefined;
  let saidFor: Day | undefined;
  /** The kinds whose records decide it. Until the first answer it can be any. */
  let needs: string[] | undefined;
  /** Somebody went on behind the first ones, and still looks at them. */
  let wantsAll = false;

  const set = (change: Partial<Found>) => {
    now = { ...now, ...change };
    tell("hits");
  };
  const gate = createGate<Found>(
    missing,
    () => ({ hits: [], failed: false }),
    (isOpen) => {
      if (isOpen) runner.restart();
      tell("hits");
    },
  );
  const runner = createRunner<Known>({
    ...{ store, isAllowed: gate.isOpen },
    async read(isLate) {
      const first = await read(isLate);
      return first && wantsAll ? rest(isLate, first) : first;
    },
    done,
  });
  function done(found: Known | undefined) {
    if (!found) return set({ failed: true });
    next = found.next;
    saidFor = found.said;
    set({ hits: found.hits, count: found.count, failed: false });
    day.answered(saidFor);
  }
  async function read(isLate: () => boolean, before?: Known): Promise<Known | null | undefined> {
    const found = await requests.hits(query, before?.next);
    if (!found) return found;
    if (isLate()) return undefined;
    store.shows(found);
    needs = found.depends_on;
    const hits = found.hits.flatMap(({ id, fields }) => fields.map((at) => ({ id, at })));
    return {
      hits: [...(before?.hits ?? []), ...hits],
      ...{ count: found.count, next: found.next ?? undefined },
      said: earlier(before?.said, found.for_day),
    };
  }
  /** What comes behind these, to the end. */
  async function rest(isLate: () => boolean, known: Known): Promise<Known | null | undefined> {
    while (known.next) {
      const more = await read(isLate, known);
      if (!more) return more;
      known = more;
    }
    // A record that moved meanwhile can be in two answers. Whoever has all of them counts them.
    const hits = [
      ...new Map(known.hits.map((hit) => [`${hit.id} ${String(hit.at)}`, hit])).values(),
    ];
    return { hits, count: hits.length, next: undefined, said: known.said };
  }
  /** Read whatever is missing. Done once it is here, or once nobody answered. */
  async function all() {
    wantsAll = true;
    const known: Known = { hits: now.hits, count: now.count ?? 0, next, said: saidFor };
    await runner.more((isLate) => rest(isLate, known), done);
  }
  return {
    kind: query.kind,
    query,
    get: () => gate.shown() ?? now,
    fieldsChanged: gate.look,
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
    forDay: () => saidFor,
    askAgain: () => runner.hear(),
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
      [next, needs, saidFor, wantsAll] = [undefined, undefined, undefined, false];
      now = { hits: [], failed: false };
      tell("hits");
      runner.restart();
    },
  };
}
export type Hits = ReturnType<typeof createHits>;
