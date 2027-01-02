import { isThere, type Act } from "./act";
import { isDone, type Rows } from "./finishing";
import { hasEnded, type Jobs } from "./jobs";
import type { createMoves } from "./moves";
import { idsOf, type Did } from "./steps";
import type { Store } from "./store";
import type { Job, Requests } from "./types";
import type { Undos } from "./undos";

/** After taking these back the records are where they were. */
const stays: Did["did"][] = ["moved", "noted", "changed", "set", "part", "option", "field"];

/** Taking something back: a change in one request, a run in several, and a large change as a job. */
export function createUndoing({
  requests,
  store,
  boards,
  rows,
  moves,
  undos,
  jobs,
  now,
  set,
  ask,
  moved,
  wake,
  steps,
  follow,
}: {
  requests: Pick<Requests, "undo">;
  store: Pick<Store, "take" | "reread">;
  boards: { refresh: () => void };
  rows: Rows;
  moves: Pick<ReturnType<typeof createMoves>, "takeBack" | "putBack">;
  undos: Undos;
  jobs: Pick<Jobs, "stop">;
  now: (id: string) => Act | undefined;
  set: (id: string, change: Partial<Act>) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  moved: (ids: string[], isThere: boolean) => void;
  wake: () => void;
  steps: {
    /** The step that this undo took out. */
    of: (undo: string) => string | undefined;
    saved: (id: string, change: string) => void;
    dropped: (id: string) => void;
  };
  /** Stay with what the server goes on with by itself, which asks here again once it has ended. */
  follow: (act: Act, job: Job) => void;
}) {
  /** Those that end after the request that is on its way. */
  const stopping = new Set<string>();

  /** Go on with an undo until nothing is left, or until somebody stops it. */
  async function undoing(act: Act) {
    const { target, part } = now(act.id) ?? {};
    if (!target) return;
    const { what } = act;
    const over = moves.takeBack(act, steps.of(act.id));
    for (;;) {
      const answer = await ask(act, () => requests.undo(act.id, target, part));
      if (!answer) return;
      if ("problem" in answer) {
        steps.dropped(act.id);
        undos.delete(target);
        over?.();
        return set(act.id, { state: "refused", problem: answer.problem });
      }
      const { revision, mark, linked, people, left, records, job } = answer;
      store.take({ revision, mark, records: [], linked, people });
      const by = part ? answer.change : answer.undo;
      const change = records && by ? { change: by } : {};
      // Whoever has the records says what they are called, for as long as they are there.
      const undone = { ...answer, linked: [], people: [] };
      if (job && !hasEnded(job)) {
        set(act.id, { state: "doing", undone, job, ...change });
        // What this person does next need not wait for thousands of records.
        follow(act, job);
        if (stopping.delete(act.id)) {
          set(act.id, { isStopping: true });
          jobs.stop(job.id);
        }
        return;
      }
      // Whatever it did not change is nothing that can be taken back.
      if (!left) undos.delete(target);
      const isOfTeam = !!answer.options?.length || !!answer.shapes?.length;
      if (!left && !records && !isOfTeam) steps.dropped(act.id);
      // The history knows a part by the change that took it back.
      else if (part && by) steps.saved(act.id, by);
      const isStopped = job ? job.state !== "done" : stopping.has(act.id);
      const state = isStopped && left ? "stopped" : left ? "doing" : "done";
      set(act.id, { state, undone, ...(job && { job }), ...change });
      const ids = idsOf(what);
      ids.forEach(store.reread);
      const isBack = (id: string) => !answer.stayed.some((one) => one.id === id && !one.field);
      over?.(answer.stayed);
      if (job || what.did === "moved" || what.did === "option" || records) boards.refresh();
      const to = isDone(act);
      if (to !== undefined) rows.left(ids.filter(isBack), to ? "done" : "open", true);
      else if (records && !stays.includes(what.did)) moved(ids.filter(isBack), isThere(act));
      if (what.did === "large" && !what.fields.length) rows.settle(what.kind);
      wake();
      // The history does not know the order of a column, so what else was dropped there goes back too.
      if (state === "done" && what.did === "moved" && what.stood?.length)
        await moves.putBack(act, what, crypto.randomUUID());
      if (state !== "doing") return;
    }
  }
  return { undoing, stopping };
}
