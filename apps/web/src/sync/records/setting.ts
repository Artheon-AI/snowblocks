import type { Act } from "./act";
import type { At } from "./edits";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Column, EditField, Named, Problem, RecordData, Requests } from "./types";

/** So many can be read at once. */
const BATCH = 100;

/** Saying the same in one cell of several records, or in none of them. */
export function createSetting({
  requests,
  store,
  edits,
  columnOf,
  begin,
  set,
  ask,
  steps,
  made,
  wake,
}: {
  requests: Pick<Requests, "read" | "change">;
  store: Pick<Store, "isCurrent" | "take" | "rely" | "reread">;
  edits: {
    finish: (id: string) => void;
    settled: (id: string) => Promise<void>;
    /** The record with what this person did to it. */
    seen: (id: string) => RecordData | undefined;
    /** Whether the cell shows a text that is not there yet. */
    lacks: (at: At) => boolean;
  };
  columnOf: (at: Pick<At, "kind" | "column">) => Column;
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
  return async function editAll(what: Extract<Did, { did: "set" }>) {
    const { kind, ids, want } = what;
    const act = begin({ id: crypto.randomUUID(), does: "edit", what, state: "waiting" });
    steps.add(act.id, what);
    made();
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const refuse = (problem: Problem) => {
      // Whoever tries again sees what is there by now.
      ids.forEach(store.reread);
      set(act.id, { state: "refused", problem });
      steps.ended(act.id);
    };
    // Those far down in a long list were never read, and others changed since.
    const unread = ids.filter((id) => !store.isCurrent(id) || edits.lacks({ ...what, id }));
    for (let from = 0; from < unread.length; from += BATCH) {
      const some = unread.slice(from, from + BATCH);
      const answer = await ask(act, () => requests.read(some));
      if (!answer) return;
      store.take(answer, some);
    }
    const all: (Named & { edit: EditField[] })[] = [];
    for (const id of ids) {
      const record = edits.seen(id);
      if (!record) return refuse("missing");
      const edit = columnOf(what).edit(record, want);
      if (edit.length) all.push({ kind, id, edit });
    }
    const about = { ...what, ids: all.map(({ id }) => id) };
    // They all say so already.
    if (!all.length) {
      set(act.id, { state: "done" });
      return steps.ended(act.id);
    }
    steps.about(act.id, about);
    set(act.id, { what: about });
    const answer = await ask(act, () => requests.change(act.id, all));
    if (!answer) return;
    if ("problem" in answer) return refuse(answer.problem);
    const { revision, mark } = answer;
    if (revision && mark) store.rely({ revision, mark });
    about.ids.forEach(store.reread);
    set(act.id, { state: "done", ...(mark && { change: mark }) });
    steps.ended(act.id, mark);
    wake();
  };
}
