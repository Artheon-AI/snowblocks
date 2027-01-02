import { keyOf } from "./entries";
import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { About, Entry, News, Requests } from "./types";

export type Told = {
  /** The newest first. Missing until the first answer. */
  entries?: Entry[];
  /** There are older ones. */
  hasMore: boolean;
  /** How many, where the server says it. */
  older?: number | undefined;
  /** The kinds of entries that there are on all of it, where the server says it. */
  available?: string[] | undefined;
  /** Older ones are on their way. */
  isReading: boolean;
  /** The last request was not answered. */
  failed: boolean;
};
type Found = Pick<Told, "older" | "available"> & { entries: Entry[]; next: string | undefined };
/** So many come in one answer. */
const PAGE = 25;
/** What this version can show. A newer server can tell of something else. */
const known = ["change", "save", "options", "pointer"];

/**
 * What happened to a record, in a run or everywhere. It is read again after something changed that
 * it is about, as far back as it is known, because one that was there can count no more.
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
    const { entries, older, available } = found;
    set({ entries, hasMore: !!next, older, available });
  }
  async function page(
    isLate: () => boolean,
    from?: Pick<Found, "entries" | "next">,
    limit?: number,
  ): Promise<Found | null | undefined> {
    const history = await requests.history(about, from?.next, limit);
    if (!history) return history;
    if (isLate()) return undefined;
    const { revision, mark, linked, people, next, older, available } = history;
    store.take({ revision, mark, records: [], linked, people });
    const before = from?.entries ?? [];
    const there = new Set(before.map(keyOf));
    // One can have moved since the page before, such as a task that somebody finished again.
    const others = history.entries.filter(
      (one) => known.includes(one.entry) && !there.has(keyOf(one)),
    );
    return {
      entries: [...before, ...others],
      next: next ?? undefined,
      older: older ?? undefined,
      available: available ?? undefined,
    };
  }
  const runner = createRunner({
    store: { history: () => store.history() + turn },
    async read(isLate) {
      const { entries = [], older } = now;
      let found = await page(isLate);
      while (found?.next) {
        const { length } = found.entries;
        if (older === undefined || found.older === undefined) {
          if (length >= entries.length) break;
          found = await page(isLate, found);
          continue;
        }
        // It ends at the same entry as before, unless very much is new.
        const more = Math.min(found.older - older, entries.length + PAGE - length, PAGE);
        if (more <= 0) break;
        found = await page(isLate, found, more);
      }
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
    reached: runner.reached,
    /** Somebody does not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** This record was erased. What was read of it before goes at once. */
    forget(id: string) {
      const names = (entry: Entry) => {
        if (entry.entry === "change") return entry.record_id === id;
        if (entry.entry === "save") return entry.records.some((one) => one.id === id);
        return entry.id === id;
      };
      if (about.id === id) return restart();
      // The answer that is on its way can name them too.
      turn++;
      const { entries } = now;
      if (!entries?.some(names)) return;
      // The others stay, with what somebody has open there.
      set({ entries: entries.filter((entry) => !names(entry)) });
      runner.restart();
    },
    restart,
  };
}
export type Timeline = ReturnType<typeof createTimeline>;
