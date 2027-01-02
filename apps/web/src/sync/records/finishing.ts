import type { Act } from "./act";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Named, Requests } from "./types";

const isFinish = ({ did }: Did) => did === "finished" || did === "reopened" || did === "completed";

/** Whether the records are done after it, if it is about that. */
export function isDone({ what, does, isAgain }: Act) {
  if (!isFinish(what)) return undefined;
  return (what.did !== "reopened") !== (does === "undo" && !isAgain);
}

/** Where rows go when somebody finishes, opens again or deletes what they are about. */
export type Leaving = "done" | "open" | "trash";
/** The rows of what can be done, which go at once and not only when the server answered. */
export type Rows = {
  /** They are about to be done, open again or in the trash. */
  leave: (ids: string[], to: Leaving) => void;
  /** The server took that, or refused it. */
  left: (ids: string[], to: Leaving, isTaken: boolean) => void;
  /** So many of this kind went to the trash or came back that only the server knows which. */
  settle: (kind: string) => void;
};

/** Finishing what can be done, such as tasks, or opening it again. */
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
    about: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
  };
  made: () => void;
  wake: () => void;
}) {
  /** The next ones wait for this one. All of `records` are one change. */
  return async function complete(id: string, records: Named[], what: Did) {
    const act = begin({ id, does: "finish", what, state: "waiting" });
    steps.add(id, what);
    made();
    const ids = records.map((record) => record.id);
    const isDone = what.did !== "reopened";
    const to = isDone ? "done" : "open";
    ids.forEach(edits.finish);
    // What was under way before this one, which is itself under way from here on.
    const before = ids.map(edits.settled);
    records.forEach((record) => edits.holdDone(id, record, isDone));
    rows.leave(ids, to);
    await Promise.all(before);
    const answer = await ask(act, () => requests.move(id, records, to));
    if (!answer) return;
    if ("problem" in answer) {
      edits.letGo(id, new Map());
      rows.left(ids, to, false);
      ids.forEach(store.reread);
      set(id, { state: "refused", problem: answer.problem });
      return steps.ended(id);
    }
    const { revision, mark, saved = [], leaves } = answer;
    if (revision && mark) store.rely({ revision, mark });
    edits.letGo(id, new Map(saved.map((one) => [one.id, one.version])));
    ids.forEach(store.reread);
    rows.left(ids, to, true);
    // Nobody hears of those that were so before, and an undo leaves them alone.
    const others = new Set(saved.flatMap((one) => (one.isChanged === false ? one.id : [])));
    const about =
      what.did === "completed" ? { ...what, ids: ids.filter((one) => !others.has(one)) } : what;
    if (mark) steps.about(id, about);
    set(id, {
      state: "done",
      what: about,
      ...(leaves && { leaves }),
      ...(mark && { change: mark }),
    });
    steps.ended(id, mark);
    wake();
  };
}
