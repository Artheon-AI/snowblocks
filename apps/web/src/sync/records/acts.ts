import type { At } from "./edits";
import * as steps from "./steps";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Undos } from "./undos";
import type {
  Column,
  EditField,
  Named,
  Problem,
  RecordData,
  Requests,
  TakenValue,
  Undone,
} from "./types";

/** Something that this person did to whole records, or took back. */
export type Act = {
  /** Names the operation, and an undo in the history as well. A repeat has the same. */
  id: string;
  does: "add" | "edit" | "delete" | "restore" | "erase" | "undo";
  what: Did;
  /** An undo after which `what` counts again. */
  isAgain?: boolean;
  /** Without an answer it is `unknown`, and asked again as soon as the server says anything. */
  state: "waiting" | "doing" | "unknown" | "stopped" | "refused" | "done";
  problem?: Problem;
  /** An answer was lost, so a refusal says nothing about the first time. */
  isUnsure?: boolean;
  /** The name that they typed to erase it. It is nowhere else, and goes with this page. */
  called?: string;
  /** The edit that it was about was not saved, and waits for its person. */
  unsaved?: At;
  /** The change or the run that an undo is about. Missing until that is saved. */
  target?: string;
  undone?: Undone;
  /** What the history calls it, if it changed anything. */
  change?: string;
  /** The addresses that a record came back without. */
  taken?: TakenValue[];
  /** Another record that was added with it, such as the company of a new contact. */
  brought?: Named;
};
/** The server takes so many records as one change. */
export const MOST_AT_ONCE = 500;
/** So many can be read at once. */
const BATCH = 100;
/** So many that are over are remembered. */
const MOST = 50;
/** Whether nothing of it is under way any more. */
export const isOver = ({ state }: Act) =>
  state === "done" || state === "refused" || state === "stopped";

/** An address that somebody did not get back, without naming this one as its holder. */
const unheldBy = <T extends Pick<TakenValue, "has">>(one: T, id: string): T =>
  one.has?.id === id ? { ...one, has: null } : one;
/** What an undo said, without what stayed of a field of this record. */
function withoutValuesOf(undone: Undone, id: string): Undone {
  const left = undone.stayed.filter((one) => !one.field || one.id !== id);
  const gone = undone.stayed.length - left.length;
  const stayed = left.map((one) => unheldBy(one, id));
  return { ...undone, stayed, stayed_count: undone.stayed_count - gone };
}

/** Whether the records are there after it, and not in the trash. */
export function isThere({ what: { did }, does, isAgain }: Act) {
  const isUndone = does === "undo" && !isAgain;
  if (did === "added" || did === "restored") return !isUndone;
  return (did === "deleted" || did === "trashed") && isUndone;
}

/**
 * Deleting, bringing back, erasing and undoing: each until the server answered, however often it takes. It
 * knows as well what this person did last, for taking that back.
 */
export function createActs({
  store,
  requests,
  edits,
  columnOf,
  undos,
  changed,
  wake,
  made,
  moved,
}: {
  store: Pick<Store, "isCurrent" | "take" | "rely" | "reread">;
  requests: Pick<Requests, "read" | "change" | "move" | "undo" | "erase">;
  edits: {
    /** Leave every cell of a record. */
    finish: (id: string) => void;
    /** No edit of this record is on its way any more. */
    settled: (id: string) => Promise<void>;
    /** The cell of an edit that the server refused. */
    refused: (edit: string) => At | undefined;
    /** Nobody wants what was typed in this record any more. */
    forget: (id: string) => void;
    /** The record with what this person did to it. */
    seen: (id: string) => RecordData | undefined;
  };
  columnOf: (at: Pick<At, "kind" | "column">) => Column;
  /** Those of runs that are not finished, also after a reload. */
  undos: Undos;
  /** One of them says something else. */
  changed: () => void;
  /** Records changed, so ask at once what. */
  wake: () => void;
  /** This person begins to change something that can stand in a list. */
  made: () => void;
  /** They put these in the trash, or brought them back. */
  moved: (ids: string[], isThere: boolean) => void;
}) {
  let all: Act[] = [];
  let done = steps.none;
  /** Undos go one after another, or the one before would stand in the way of the next. */
  let line = Promise.resolve();
  let inLine = 0;
  /** Those that got no answer, until it is time to ask again. */
  let asking: (() => void)[] = [];
  /** How often it was time. */
  let times = 0;
  /** Undos of a step that is still being saved, by the step. */
  const waiting = new Map<string, (change: string | undefined) => void>();
  const stopping = new Set<string>();

  const isHere = ({ id }: Act) => all.some((act) => act.id === id);
  const now = (id: string) => all.find((act) => act.id === id);
  function set(id: string, change: Partial<Act>) {
    all = all.map((act) => (act.id === id ? { ...act, ...change } : act));
    changed();
  }
  function begin(act: Act) {
    const over = all.filter(isOver);
    const old = over.slice(0, Math.max(0, over.length - MOST));
    all = [...all.filter((one) => !old.includes(one)), act];
    changed();
    return act;
  }
  /** Ask until there is an answer. Nothing comes back when it does not count any more. */
  async function ask<T>(act: Act, request: () => Promise<T | undefined>) {
    for (;;) {
      if (!isHere(act)) return undefined;
      set(act.id, { state: "doing" });
      const before = times;
      const answer = await request();
      if (!isHere(act)) return undefined;
      if (answer) return answer;
      set(act.id, { state: "unknown", isUnsure: true });
      // The server said something in the meantime, and may say nothing more for long.
      if (times !== before) continue;
      await new Promise<void>((again) => asking.push(again));
    }
  }

  async function move(does: "delete" | "restore", records: Named[], what: Did) {
    const act = begin({ id: crypto.randomUUID(), does, what, state: "waiting" });
    // It is the last step from now on. Whoever takes it back at once waits for it.
    done = steps.add(done, { id: act.id, what });
    if (does === "delete") made();
    const ids = records.map(({ id }) => id);
    // What they typed there belongs to the record, wherever it is.
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const to = does === "delete" ? "trash" : "back";
    const answer = await ask(act, () => requests.move(act.id, records, to));
    if (!answer) return;
    if ("problem" in answer) {
      set(act.id, { state: "refused", problem: answer.problem });
      return ended(act.id);
    }
    const { revision, mark, taken } = answer;
    if (revision && mark) store.rely({ revision, mark });
    ids.forEach(store.reread);
    moved(ids, does === "restore");
    set(act.id, { state: "done", taken, ...(mark && { change: mark }) });
    ended(act.id, mark);
    wake();
  }

  /** Say the same in one cell of all of these, or in none of them. */
  async function editAll(what: Extract<Did, { did: "set" }>) {
    const { kind, ids, want } = what;
    const act = begin({ id: crypto.randomUUID(), does: "edit", what, state: "waiting" });
    done = steps.add(done, { id: act.id, what });
    made();
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const refuse = (problem: Problem) => {
      // Whoever tries again sees what is there by now.
      ids.forEach(store.reread);
      set(act.id, { state: "refused", problem });
      ended(act.id);
    };
    // Those far down in a long list were never read, and others changed since.
    const unread = ids.filter((id) => !store.isCurrent(id));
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
      return ended(act.id);
    }
    done = steps.about(done, act.id, about);
    set(act.id, { what: about });
    const answer = await ask(act, () => requests.change(act.id, all));
    if (!answer) return;
    if ("problem" in answer) return refuse(answer.problem);
    const { revision, mark } = answer;
    if (revision && mark) store.rely({ revision, mark });
    about.ids.forEach(store.reread);
    set(act.id, { state: "done", ...(mark && { change: mark }) });
    ended(act.id, mark);
    wake();
  }

  /** Erase a record for good. Nothing of it stays on this page either, and nobody undoes it. */
  async function erase(record: Named, called?: string) {
    const what: Did = { did: "erased", ...record };
    const act = begin({
      ...{ id: crypto.randomUUID(), does: "erase", what, state: "waiting" },
      ...(called && { called }),
    });
    const answer = await ask(act, () => requests.erase(act.id, record.id));
    if (!answer) return;
    if ("problem" in answer) return set(act.id, { state: "refused", problem: answer.problem });
    edits.forget(record.id);
    // Whoever has the record says now that it is gone.
    store.take({ ...answer, records: [], linked: [], people: [] }, [record.id]);
    set(act.id, { state: "done" });
    wake();
  }
  /** A record is erased, whoever did it. No message says anything of it any more. */
  function forget(id: string) {
    done = steps.forgotten(done, id);
    const isLeft = (act: Act) =>
      !isOver(act) || act.does === "erase" || !steps.isAbout(act.what, id);
    all = all.filter(isLeft).map(({ undone, taken, ...act }) => ({
      ...act,
      ...(undone && { undone: withoutValuesOf(undone, id) }),
      ...(taken && { taken: taken.map((one) => unheldBy(one, id)) }),
    }));
    changed();
  }

  /** Go on with an undo until nothing is left, or until somebody stops it. */
  async function undoing(act: Act) {
    const { target } = now(act.id) ?? {};
    if (!target) return;
    for (;;) {
      const answer = await ask(act, () => requests.undo(act.id, target));
      if (!answer) return;
      if ("problem" in answer) {
        done = steps.dropped(done, act.id);
        undos.delete(target);
        return set(act.id, { state: "refused", problem: answer.problem });
      }
      const { revision, mark, linked, people, left, records } = answer;
      store.take({ revision, mark, records: [], linked, people });
      const change = records ? { change: act.id } : {};
      // Whatever it did not change is nothing that can be taken back.
      if (!left) undos.delete(target);
      if (!left && !records) done = steps.dropped(done, act.id);
      const state = !left ? "done" : stopping.has(act.id) ? "stopped" : "doing";
      // Whoever has the records says what they are called, for as long as they are there.
      set(act.id, { state, undone: { ...answer, linked: [], people: [] }, ...change });
      const { what } = act;
      const ids = steps.idsOf(what);
      ids.forEach(store.reread);
      const stayed = answer.stayed.filter(({ field }) => !field).map(({ id }) => id);
      if (records && what.did !== "changed" && what.did !== "set")
        moved(
          ids.filter((id) => !stayed.includes(id)),
          isThere(act),
        );
      wake();
      if (state !== "doing") return;
    }
  }
  function queue(undo: () => Promise<void>) {
    inLine++;
    line = line.then(undo).finally(() => inLine--);
  }

  function goOn(id: string) {
    const act = now(id);
    if (act?.state !== "stopped") return;
    stopping.delete(id);
    queue(() => undoing(act));
  }

  /** Take back a change or a run, whoever did it. One that was begun before goes on. */
  function undo(target: string, what: Did) {
    const begun = undos.get(target);
    if (begun && now(begun)) {
      goOn(begun);
      return begun;
    }
    const id = begun ?? crypto.randomUUID();
    if (what.did === "run") undos.set(target, id);
    const next = steps.undone(done, { change: target, what }, id);
    done = next.steps;
    const { isAgain } = next;
    const state = inLine ? "waiting" : "doing";
    const act = begin({ id, does: "undo", what: next.what, isAgain, state, target });
    made();
    queue(() => undoing(act));
    return id;
  }

  /** That step was saved as this change, or changed nothing, or was refused. */
  function ended(id: string, change?: string) {
    if (change) done = steps.saved(done, id, change);
    else if (!edits.refused(id)) done = steps.dropped(done, id);
    waiting.get(id)?.(change);
    waiting.delete(id);
  }

  /** Ask again for everything that got no answer. */
  function askAgain() {
    times++;
    const those = asking;
    asking = [];
    those.forEach((again) => again());
  }

  return {
    all: () => all,
    /** How many of them are not known to be saved. */
    unfinished: () => all.filter((act) => !isOver(act)).length,
    delete: (record: Named) => void move("delete", [record], { did: "deleted", ...record }),
    /** Delete up to `MOST_AT_ONCE` records as one change. `called` is what people call several of them. */
    deleteAll: (records: Named[], called: string) => {
      const [first] = records;
      if (!first) return;
      const ids = records.map(({ id }) => id);
      const isOne = records.length === 1;
      const what: Did = isOne ? { did: "deleted", ...first } : { did: "trashed", ids, called };
      void move("delete", records, what);
    },
    /** Say this in one cell of up to `MOST_AT_ONCE` records, as one change. */
    editAll: (records: string[], { kind, column }: Pick<At, "kind" | "column">, want: string) => {
      if (records.length) void editAll({ did: "set", ...{ kind, column, want, ids: records } });
    },
    restore: (record: Named) => void move("restore", [record], { did: "restored", ...record }),
    erase: (record: Named, called?: string) => void erase(record, called),
    forget,
    undo,
    /** What this person did last here, as long as it can be taken back. */
    lastStep: () => steps.last(done)?.id,
    /** Take back what this person did last on this page. Says whether there was anything. */
    undoLast: (): boolean => {
      const step = steps.last(done);
      if (!step) return false;
      if (step.change) {
        undo(step.change, step.what);
        return true;
      }
      const [id, unsaved] = [crypto.randomUUID(), edits.refused(step.id)];
      const act: Act = { id, does: "undo", what: step.what, state: "waiting" };
      if (unsaved) {
        begin({ ...act, state: "refused", unsaved });
        return true;
      }
      done = steps.dropped(done, step.id);
      begin(act);
      const isSaved = new Promise<string | undefined>((go) => waiting.set(step.id, go));
      queue(async () => {
        const change = await isSaved;
        if (!isHere(act)) return;
        if (change) {
          const again = steps.add(done, { ...step, change });
          done = steps.undone(again, { change, what: step.what }, id).steps;
          set(id, { target: change });
          return undoing(act);
        }
        const refused = edits.refused(step.id);
        if (refused) {
          done = steps.add(done, step);
          return set(id, { state: "refused", unsaved: refused });
        }
        // It changed nothing after all.
        all = all.filter((one) => one.id !== id);
        changed();
      });
      return true;
    },
    /** Finish with the changes that the server is at. */
    stop: (id: string) => void stopping.add(id),
    goOn,

    /**
     * This person added a record, which can have brought another one along. Where they see it by
     * itself nothing has to say so.
     */
    added(
      record: Named,
      { mark }: { mark: string },
      {
        brought,
        isSeen,
      }: { brought?: Named | undefined; isSeen?: (() => Promise<boolean>) | undefined } = {},
    ) {
      const what: Did = { did: "added", ...record };
      done = steps.add(done, { id: mark, change: mark, what });
      const act: Act = { id: mark, does: "add", what, state: "done", change: mark };
      const say = () => void begin({ ...act, ...(brought && { brought }) });
      if (!isSeen) return say();
      changed();
      // Meanwhile they can have taken it back.
      void isSeen().then((isIt) => !isIt && done.all.some(({ id }) => id === mark) && say());
    },
    /** They left something else in a cell. */
    edited(id: string, at: At) {
      done = steps.add(done, { id, what: { did: "edited", at } });
    },
    ended,

    askAgain,
    /** The database went back to a copy, so nothing of it can be taken back by its ID. */
    restored() {
      [all, done] = [[], steps.none];
      waiting.forEach((go) => go(undefined));
      waiting.clear();
      undos.clear();
      askAgain();
      changed();
    },
  };
}
export type Acts = ReturnType<typeof createActs>;
