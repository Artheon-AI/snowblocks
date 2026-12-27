// PROTOTYPE ONLY. What somebody's agent did for one request. Its changes are saved at once like
// everyone else's, stay marked until somebody looked at them, and can go back together.
import { useSyncExternalStore } from "react";

import { recordIn, type Data, type Entry, type Rec, type Ref, type Who } from "../model";

export type Run = {
  id: string;
  who: Who;
  /** What it was asked to do. */
  asked: string;
  at: string;
  /** Every value it changed and that still stands, by record. */
  changes: Map<Ref, Entry[]>;
  values: number;
  /** Tasks and notes it added. */
  added: number;
  undone: boolean;
};

const known = new WeakMap<Data["history"], { tasks: unknown; notes: unknown; runs: Run[] }>();
/** The newest first. */
export function runsIn(data: Data): Run[] {
  const cached = known.get(data.history);
  if (cached?.tasks === data.tasks && cached.notes === data.notes) return cached.runs;
  const runs = new Map<string, Run>();
  for (const entry of Object.values(data.history)) {
    const { run } = entry.who;
    if (!run || entry.undoes) continue;
    let one = runs.get(run);
    if (!one) {
      one = {
        id: run,
        who: entry.who,
        asked: entry.who.asked ?? "",
        at: entry.at,
        changes: new Map(),
        values: 0,
        added: 0,
        undone: true,
      };
      runs.set(run, one);
    }
    if (entry.at > one.at) one.at = entry.at;
    if (entry.undone) continue;
    one.undone = false;
    one.changes.set(entry.ref, [...(one.changes.get(entry.ref) ?? []), entry]);
    one.values += 1;
  }
  for (const thing of [...Object.values(data.tasks), ...Object.values(data.notes)]) {
    const one = thing.by.run ? runs.get(thing.by.run) : undefined;
    if (one) one.added += 1;
  }
  const all = [...runs.values()].sort((a, b) => b.at.localeCompare(a.at));
  known.set(data.history, { tasks: data.tasks, notes: data.notes, runs: all });
  return all;
}

/** Those whose marks somebody put away, and the one that is still at work. */
let state: { seen: string[]; working: string | null } = { seen: [], working: null };
const listeners = new Set<() => void>();
export function setRuns(patch: Partial<typeof state>): void {
  state = { ...state, ...patch };
  for (const listener of listeners) listener();
}
export const useRuns = (): typeof state =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => state,
  );
export const seenRun = (id: string): void => setRuns({ seen: [...state.seen, id] });

/** The newest run nobody has put away yet. */
export function useFresh(data: Data): Run | undefined {
  const { seen } = useRuns();
  const [run] = runsIn(data);
  return run && !run.undone && !seen.includes(run.id) ? run : undefined;
}

/** What the run changed in one field of one record. */
export const changeAt = (run: Run | undefined, ref: Ref, field: string): Entry | undefined =>
  run?.changes.get(ref)?.findLast((entry) => entry.field === field);

export const recordsIn = (data: Data, run: Run): Rec[] =>
  [...run.changes.keys()].flatMap((ref) => recordIn(data, ref) ?? []);
