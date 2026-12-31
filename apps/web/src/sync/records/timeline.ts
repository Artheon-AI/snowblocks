import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { About, Change, News, Requests } from "./types";

export type Told = {
  /** The newest first. Missing until the first answer. */
  entries?: Change[];
  /** There are older ones. */
  hasMore: boolean;
  /** How many, where the server says it. */
  older?: number | undefined;
  /** Older ones are on their way. */
  isReading: boolean;
  /** The last request was not answered. */
  failed: boolean;
};
type Found = { entries: Change[]; next: string | undefined; older: number | undefined };

/**
 * What happened to a record, in a run or everywhere. It is read again after something changed that
 * it is about, with as many entries as are known, because one that was there can count no more.
 */
export function createTimeline(
  about: About,
  {
    requests,
    store,
    kinds,
  }: {
    requests: Pick<Requests, "history">;
    store: Store;
    /** The kinds whose changes can be in it beside those of the record. */
    kinds: string[];
  },
) {
  const { tell, watch } = createTold();
  let now: Told = { hasMore: false, isReading: false, failed: false };
  let next: string | undefined;
  /** Somebody asked for older ones while it was read again. */
  let isWaiting = false;
  /** Counts how often what was asked for until then stopped counting. */
  let turn = 0;

  function set(change: Partial<Told>) {
    now = { ...now, ...change };
    tell("timeline");
  }
  function apply(found: Found) {
    next = found.next;
    set({ entries: found.entries, hasMore: !!next, older: found.older });
  }
  async function page(
    isLate: () => boolean,
    from?: Pick<Found, "entries" | "next">,
  ): Promise<Found | undefined> {
    const history = await requests.history(about, from?.next);
    if (!history || isLate()) return undefined;
    const { linked, people } = history;
    // Only a change has a revision and a mark. Never advance the store with an entry ID.
    const changes = history.entries.filter(
      (one) => one.entry === "change" || one.entry === "save" || one.entry === "options",
    );
    const entries = [...(from?.entries ?? []), ...changes];
    // The answer is from after its newest entry, so the page has to hear when that is gone.
    const [newest] = entries;
    if (newest)
      store.take({ revision: newest.revision, mark: newest.id, records: [], linked, people });
    return { entries, next: history.next ?? undefined, older: history.older ?? undefined };
  }
  const runner = createRunner({
    store: { history: () => store.history() + turn },
    async read(isLate) {
      const known = now.entries?.length ?? 0;
      let found = await page(isLate);
      while (found?.next && found.entries.length < known) found = await page(isLate, found);
      return found;
    },
    done(found: Found | undefined) {
      if (found) apply(found);
      if (now.failed || !found) set({ failed: !found });
      if (!isWaiting) return;
      isWaiting = false;
      if (found) void older();
      else set({ isReading: false });
    },
  });
  /** Read the ones before the last one. */
  async function older() {
    const { entries } = now;
    if (!next || !entries) return set({ isReading: false });
    set({ isReading: true });
    if (runner.isRunning()) return void (isWaiting = true);
    const from = { entries, next };
    await runner.more(
      (isLate) => page(isLate, from),
      (found) => {
        if (found) apply(found);
        set({ failed: !found });
      },
    );
    set({ isReading: false });
  }

  /** Nothing of it counts, such as after the database went back to a copy. */
  function restart() {
    turn++;
    [next, isWaiting] = [undefined, false];
    now = { hasMore: false, isReading: false, failed: false };
    tell("timeline");
    runner.restart();
  }

  return {
    get: () => now,
    watch: (changed: () => void) => watch("timeline", changed),
    show: () => runner.show(),
    isShown: runner.isShown,
    older,
    hear({ changed, many }: News) {
      const isAbout = ({ kind, id }: { kind: string; id: string }) =>
        !about.kind || id === about.id || kinds.includes(kind);
      const isIn = (kind: string) => !about.kind || kind === about.kind || kinds.includes(kind);
      // One that names no record is an undo that put nothing back. Nobody says what it was about.
      const isUndo = !changed.length && !many.length;
      if (isUndo || changed.some(isAbout) || many.some(isIn)) runner.hear();
    },
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** This record was erased. What was read of it before goes at once. */
    forget(id: string) {
      const names = (entry: Change) =>
        entry.entry === "change"
          ? entry.record_id === id
          : // An entry of a kind that this version does not know names nobody here.
            entry.entry === "save" && entry.records.some((one) => one.id === id);
      if (about.id === id || now.entries?.some(names)) restart();
      // The answer that is on its way can name them too.
      else turn++;
    },
    restart,
  };
}
export type Timeline = ReturnType<typeof createTimeline>;
