import type { Act, Setting } from "./act";
import { addsOne } from "./newcomers";
import type { At } from "./edits";
import type { ChangeIn, Left } from "./for-many";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { EditField, Named, Problem, RecordData, Requests } from "./types";

/** So many can be read at once. */
const BATCH = 100;

/** Saying the same in one cell of several records, or in none of them. */
export function createSetting({
  requests,
  store,
  edits,
  changeIn,
  isGone,
  begin,
  set,
  drop,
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
  changeIn: ChangeIn;
  /** Whether nobody has this cell any more. With `anew` the server says it once more. */
  isGone: (at: Pick<At, "kind" | "column">, anew?: boolean) => Promise<boolean>;
  begin: (act: Act) => Act;
  set: (id: string, change: Partial<Act>) => void;
  /** Somebody reads elsewhere what became of it. */
  drop: (id: string) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  steps: {
    add: (id: string, what: Did) => void;
    about: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
  };
  made: () => void;
  wake: () => void;
}) {
  return async function editAll(
    id: string,
    what: Extract<Did, { did: "set" }>,
    { saved, refused }: Omit<Setting, "isNamed"> = {},
  ) {
    const { kind, ids, want } = what;
    const act = begin({ id, does: "edit", what, state: "waiting" });
    steps.add(act.id, what);
    made();
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const refuse = (problem: Problem) => {
      // Whoever tries again sees what is there by now.
      ids.forEach(store.reread);
      steps.ended(act.id);
      if (refused?.(problem)) drop(act.id);
      else set(act.id, { state: "refused", problem });
    };
    // Those far down in a long list were never read, and others changed since.
    const unread = ids.filter((id) => !store.isCurrent(id) || edits.lacks({ ...what, id }));
    for (let from = 0; from < unread.length; from += BATCH) {
      const some = unread.slice(from, from + BATCH);
      const answer = await ask(act, () => requests.read(some));
      if (!answer) return;
      store.take(answer, some);
    }
    if (await isGone(what)) return refuse("field_gone");
    const all: (Named & { edit: EditField[] })[] = [];
    const left = new Map<Left, number>();
    for (const id of ids) {
      const record = edits.seen(id);
      if (!record) return refuse("missing");
      const edit = changeIn(what, record, want);
      if (typeof edit === "string") left.set(edit, (left.get(edit) ?? 0) + 1);
      else all.push({ kind, id, edit });
    }
    const about = { ...what, ids: all.map(({ id }) => id) };
    const stays = [...left].map(([why, count]) => ({ why, count }));
    const over = (change: Partial<Act>) => {
      set(act.id, { state: "done", ...(stays.length && { left: stays }), ...change });
      saved?.();
    };
    if (!all.length) {
      over({});
      return steps.ended(act.id);
    }
    steps.about(act.id, about);
    set(act.id, { what: about });
    const answer = await ask(act, () => requests.change(act.id, all));
    if (!answer) return;
    if ("problem" in answer) {
      const isOver = answer.problem === "invalid" && (await isGone(what, true));
      return refuse(isOver ? "field_gone" : answer.problem);
    }
    // The cells name a new option by what the field has.
    if (addsOne(want.split("\n"))) await isGone(what, true);
    const { revision, mark } = answer;
    if (revision && mark) store.rely({ revision, mark });
    about.ids.forEach(store.reread);
    over(mark ? { change: mark } : {});
    steps.ended(act.id, mark);
    wake();
  };
}
