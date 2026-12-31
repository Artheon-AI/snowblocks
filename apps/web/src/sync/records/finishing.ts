import type { Act } from "./act";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Named, Requests } from "./types";

const isFinish = ({ did }: Did) => did === "finished" || did === "reopened";

/** Whether the records are done after it, if it is about that. */
export function isDone({ what, does, isAgain }: Act) {
  if (!isFinish(what)) return undefined;
  return (what.did === "finished") !== (does === "undo" && !isAgain);
}

/** Where rows go when somebody finishes, opens again or deletes what they are about. */
export type Leaving = "done" | "open" | "trash";
/** The rows of what can be done, which go at once and not only when the server answered. */
export type Rows = {
  /** They are about to be done, open again or in the trash. */
  leave: (ids: string[], to: Leaving) => void;
  /** The server took that, or refused it. */
  left: (ids: string[], to: Leaving, isTaken: boolean) => void;
};

/** Finishing something that can be done, such as a task, or opening it again. */
export function createFinishing({
  requests,
  store,
  edits,
  rows,
  begin,
  set,
  ask,
  steps,
  made,
  wake,
}: {
  requests: Pick<Requests, "move">;
  store: Pick<Store, "rely" | "reread">;
  edits: {
    finish: (id: string) => void;
    settled: (id: string) => Promise<void>;
    letGo: (by: string, saved: Map<string, number>) => void;
    /** Show a record as done, or as open again, until it is known what became of that. */
    holdDone: (by: string, record: Named, isDone: boolean) => void;
  };
  rows: Rows;
  begin: (act: Act) => Act;
  set: (id: string, change: Partial<Act>) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  steps: {
    add: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
  };
  made: () => void;
  wake: () => void;
}) {
  /** The next ones wait for this one. */
  return async function complete(record: Named, isDone: boolean) {
    const what: Did = { did: isDone ? "finished" : "reopened", ...record };
    const act = begin({ id: crypto.randomUUID(), does: "finish", what, state: "waiting" });
    steps.add(act.id, what);
    made();
    const ids = [record.id];
    const to = isDone ? "done" : "open";
    edits.finish(record.id);
    // What was under way before this one, which is itself under way from here on.
    const before = edits.settled(record.id);
    edits.holdDone(act.id, record, isDone);
    rows.leave(ids, to);
    await before;
    const answer = await ask(act, () => requests.move(act.id, [record], to));
    if (!answer) return;
    if ("problem" in answer) {
      edits.letGo(act.id, new Map());
      rows.left(ids, to, false);
      store.reread(record.id);
      set(act.id, { state: "refused", problem: answer.problem });
      return steps.ended(act.id);
    }
    const { revision, mark, saved = [] } = answer;
    if (revision && mark) store.rely({ revision, mark });
    edits.letGo(act.id, new Map(saved.map(({ id, version }) => [id, version])));
    store.reread(record.id);
    rows.left(ids, to, true);
    set(act.id, { state: "done", ...(mark && { change: mark }) });
    steps.ended(act.id, mark);
    wake();
  };
}
