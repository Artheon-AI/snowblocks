import { withoutValuesOf, type Act } from "./act";
import type { At } from "./edits";
import { createMoves, type Move } from "./moves";
import * as steps from "./steps";
import type { Back, Did, Step } from "./steps";
import type { Store } from "./store";
import type { Undos } from "./undos";
import type {
  Column,
  EditField,
  Follows,
  Named,
  OptionChange,
  OptionRefused,
  PartOfRun,
  Problem,
  RecordData,
  Requests,
} from "./types";

/** What somebody does to an option, and who hears why not. */
export type OptionAct = {
  /** What it is called in a message. */
  name: string;
  what: "added" | "edited" | "moved" | "removed";
  /** What the option is called that its records get. */
  to?: string | undefined;
  refused: (why: OptionRefused) => boolean;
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

/** After taking these back the records are where they were. */
const stays: Did["did"][] = ["moved", "noted", "changed", "set", "part", "option"];
const isFinish = ({ did }: Did) => did === "finished" || did === "reopened";

/** Whether the records are done after it, if it is about that. */
export function isDone({ what, does, isAgain }: Act) {
  if (!isFinish(what)) return undefined;
  return (what.did === "finished") !== (does === "undo" && !isAgain);
}

/** Where rows go when somebody finishes, opens again or deletes what they are about. */
export type Leaving = "done" | "open" | "trash";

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
  boards,
  columnOf,
  isOfBoard,
  options,
  undos,
  changed,
  wake,
  made,
  moved,
  rows,
}: {
  store: Pick<Store, "isCurrent" | "take" | "rely" | "reread">;
  requests: Pick<Requests, "read" | "change" | "move" | "put" | "undo" | "erase" | "option">;
  /** The columns of the boards. */
  boards: Parameters<typeof createMoves>[0]["boards"] & {
    /** This person changed something that decides what is where. */
    refresh: () => void;
  };
  edits: Parameters<typeof createMoves>[0]["edits"] & {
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
    /** Whether the cell shows a text that is not there yet. */
    lacks: (at: At) => boolean;
    /** Show a record as done, or as open again, until it is known what became of that. */
    holdDone: (by: string, record: Named, isDone: boolean) => void;
  };
  columnOf: (at: Pick<At, "kind" | "column">) => Column;
  /** Whether records of this kind stand on a board by this column. */
  isOfBoard: (at: Pick<At, "kind" | "column">) => boolean;
  /** What this person changes about the options of the team, for every place that shows them. */
  options: {
    show: (id: string, change: OptionChange) => void;
    saved: (id: string) => void;
    drop: (id: string) => void;
  };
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
  /** The rows of what can be done, which go at once and not only when the server answered. */
  rows: {
    /** They are about to be done, open again or in the trash. */
    leave: (ids: string[], to: Leaving) => void;
    /** The server took that, or refused it. */
    left: (ids: string[], to: Leaving, isTaken: boolean) => void;
  };
}) {
  let all: Act[] = [];
  let done = steps.none;
  /**
   * Undos and moves of cards go one after another, or the one before would stand in the way of the
   * next.
   */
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
      edits.holdIs(act.id, "unknown");
      // The server said something in the meantime, and may say nothing more for long.
      if (times !== before) continue;
      await new Promise<void>((again) => asking.push(again));
    }
  }

  /** Finish a record, or open it again. The next ones wait for this one. */
  async function complete(record: Named, isDone: boolean) {
    const what: Did = { did: isDone ? "finished" : "reopened", ...record };
    const act = begin({ id: crypto.randomUUID(), does: "finish", what, state: "waiting" });
    done = steps.add(done, { id: act.id, what });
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
      return ended(act.id);
    }
    const { revision, mark, saved = [] } = answer;
    if (revision && mark) store.rely({ revision, mark });
    edits.letGo(act.id, new Map(saved.map(({ id, version }) => [id, version])));
    store.reread(record.id);
    rows.left(ids, to, true);
    set(act.id, { state: "done", ...(mark && { change: mark }) });
    ended(act.id, mark);
    wake();
  }

  async function move(does: "delete" | "restore", records: Named[], what: Did) {
    const act = begin({ id: crypto.randomUUID(), does, what, state: "waiting" });
    // It is the last step from now on. Whoever takes it back at once waits for it.
    done = steps.add(done, { id: act.id, what });
    if (does === "delete") made();
    const ids = records.map(({ id }) => id);
    if (does === "delete") rows.leave(ids, "trash");
    // What they typed there belongs to the record, wherever it is.
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const to = does === "delete" ? "trash" : "back";
    const answer = await ask(act, () => requests.move(act.id, records, to));
    if (!answer) return;
    if ("problem" in answer) {
      if (does === "delete") rows.left(ids, "trash", false);
      set(act.id, { state: "refused", problem: answer.problem });
      return ended(act.id);
    }
    const { revision, mark, taken } = answer;
    if (revision && mark) store.rely({ revision, mark });
    ids.forEach(store.reread);
    if (does === "delete") rows.left(ids, "trash", true);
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
    all = all.filter(isLeft).map((act) => withoutValuesOf(act, id));
    changed();
  }

  /** Go on with an undo until nothing is left, or until somebody stops it. */
  async function undoing(act: Act) {
    const { target, part } = now(act.id) ?? {};
    if (!target) return;
    const { what } = act;
    const over = moves.takeBack(act, done.undos[act.id]?.step.id);
    for (;;) {
      const answer = await ask(act, () => requests.undo(act.id, target, part));
      if (!answer) return;
      if ("problem" in answer) {
        done = steps.dropped(done, act.id);
        undos.delete(target);
        over?.();
        return set(act.id, { state: "refused", problem: answer.problem });
      }
      const { revision, mark, linked, people, left, records } = answer;
      store.take({ revision, mark, records: [], linked, people });
      const by = part ? answer.change : act.id;
      const change = records && by ? { change: by } : {};
      // Whatever it did not change is nothing that can be taken back.
      if (!left) undos.delete(target);
      if (!left && !records && !answer.options?.length) done = steps.dropped(done, act.id);
      // The history knows a part by the change that took it back.
      else if (part && by) done = steps.saved(done, act.id, by);
      const state = !left ? "done" : stopping.has(act.id) ? "stopped" : "doing";
      // Whoever has the records says what they are called, for as long as they are there.
      set(act.id, { state, undone: { ...answer, linked: [], people: [] }, ...change });
      const ids = steps.idsOf(what);
      ids.forEach(store.reread);
      const isBack = (id: string) => !answer.stayed.some((one) => one.id === id && !one.field);
      over?.(answer.stayed);
      if (what.did === "moved" || what.did === "option" || records) boards.refresh();
      const to = isDone(act);
      if (to !== undefined) rows.left(ids.filter(isBack), to ? "done" : "open", true);
      else if (records && !stays.includes(what.did)) moved(ids.filter(isBack), isThere(act));
      wake();
      // The history does not know the order of a column, so what else was dropped there goes back too.
      if (state === "done" && what.did === "moved" && what.stood?.length)
        await moves.putBack(act, what, crypto.randomUUID());
      if (state !== "doing") return;
    }
  }
  function queue(go: () => Promise<void>) {
    inLine++;
    line = line.then(go).finally(() => inLine--);
  }
  const moves = createMoves({
    ...{ requests, store, edits, boards, begin, set, ask, queue, made, wake },
    steps: {
      add: (id, what) => void (done = steps.add(done, { id, what })),
      about: (id, what) => void (done = steps.about(done, id, what)),
      ended,
    },
  });
  /** Take back a drop within a column, which the history does not know. */
  function putBack({ what }: Step) {
    if (what.did !== "placed") return;
    const id = crypto.randomUUID();
    const act = begin({ id, does: "undo", what, state: inLine ? "waiting" : "doing" });
    made();
    queue(() => moves.putBack(act, what, id));
  }

  /**
   * Change the options of a list, one change after the other. Every place shows it at once.
   * `refused` hears why it was not saved, and says whether somebody reads that where they are.
   */
  function changeOption(
    change: OptionChange,
    { name, what, to, refused }: OptionAct,
  ): { id: string; done: Promise<void> } {
    const id = crypto.randomUUID();
    const said: Did = { did: "option", list: change.list, name, what, gave: to };
    const state = inLine ? "waiting" : "doing";
    const act = begin({ id, does: "edit", what: said, state });
    done = steps.add(done, { id, what: said });
    made();
    options.show(id, change);
    const answered = new Promise<void>((over) =>
      queue(async () => {
        const answer = await ask(act, () => requests.option(id, change));
        if (!answer || "problem" in answer) {
          options.drop(id);
          if (answer) {
            ended(id);
            if (refused(answer)) all = all.filter((one) => one.id !== id);
            else set(id, { state: "refused", problem: answer.problem });
            changed();
            // What is there is something else than they saw.
            wake();
          }
          return over();
        }
        const { revision, mark, records } = answer;
        if (revision && mark) store.rely({ revision, mark });
        options.saved(id);
        set(id, { state: "done", what: { ...said, records }, ...(mark && { change: mark }) });
        ended(id, mark);
        // A column can be new, gone or elsewhere.
        boards.refresh();
        wake();
        over();
      }),
    );
    return { id, done: answered };
  }
  /** Take back something that is in no history. */
  function takeBack({ what }: Step, back: Back) {
    const act = begin({ id: crypto.randomUUID(), does: "undo", what, state: "waiting" });
    queue(async () => {
      const answer = await ask(act, back);
      if (!answer) return;
      const { problem } = answer;
      set(act.id, problem ? { state: "refused", problem } : { state: "done" });
    });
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

  /** Take back what a run changed on one record, or in one field of it, and nothing else. */
  function undoPart(
    target: string,
    {
      kind,
      record: id,
      field,
      what: whole,
    }: PartOfRun & {
      kind: string;
      /** What it did to the whole record, if it did that: `added`, `deleted` or `restored`. */
      what?: string;
    },
  ) {
    const did = whole === "added" || whole === "deleted" || whole === "restored" ? whole : "part";
    const what: Did =
      did === "part" ? { did, kind, id, ...(field && { field }) } : { did, kind, id };
    const act = begin({
      ...{ id: crypto.randomUUID(), does: "undo", what, target },
      state: inLine ? "waiting" : "doing",
      part: { record: id, ...(field && { field }) },
    });
    done = steps.add(done, { id: act.id, what, isUndo: true });
    made();
    queue(() => undoing(act));
  }

  /** That step was saved as this change, or changed nothing, or was refused. */
  function ended(id: string, change?: string, follows?: Follows[]) {
    const what = done.all.find((step) => step.id === id)?.what;
    // What a cell says is seen there, but not what else is different because of it.
    if (change && what && follows?.some(({ fields }) => fields.length))
      begin({ id: change, does: "edit", what, state: "done", change, follows });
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
    /** Finish something that can be done, or open it again. */
    complete: (record: Named, isDone: boolean) => void complete(record, isDone),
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
      if (!records.length) return;
      if (isOfBoard({ kind, column })) moves.move({ kind, column, ids: records, to: want });
      else void editAll({ did: "set", ...{ kind, column, want, ids: records } });
    },
    /** Move up to `MOST_AT_ONCE` cards of a board, as one change. */
    move: (move: Move) => moves.move(move),
    /** Move those all the same that somebody else moved first. */
    moveAgain: (id: string) => {
      const { what, kept = [], place } = now(id) ?? {};
      if (what?.did !== "moved" && what?.did !== "placed" && what?.did !== "noted") return;
      const from = new Map(kept.flatMap(({ id, now }) => (now ? [[id, now] as const] : [])));
      const { kind, column, to, also } = what;
      moves.move({ kind, column, to, place, from, also, ids: [...from.keys()] });
    },
    changeOption,
    /** They changed something else that holds for everybody, which `back` takes back. */
    changedSetting: (called: string, back: Back) => {
      const id = crypto.randomUUID();
      done = steps.add(done, { id, change: id, what: { did: "setting", called }, back });
      made();
    },
    restore: (record: Named) => void move("restore", [record], { did: "restored", ...record }),
    erase: (record: Named, called?: string) => void erase(record, called),
    forget,
    undo,
    undoPart,
    /** What this person did last here, as long as it can be taken back. */
    lastStep: () => steps.last(done)?.id,
    /** Take back what this person did last on this page. Says whether there was anything. */
    undoLast: (): boolean => {
      const step = steps.last(done);
      if (!step) return false;
      if (step.back) {
        done = steps.dropped(done, step.id);
        takeBack(step, step.back);
        return true;
      }
      if (step.change && step.what.did === "placed") {
        done = steps.dropped(done, step.id);
        putBack(step);
        return true;
      }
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
        if (change && step.what.did === "placed") {
          // Only now it is known beside which cards they stood.
          const what = now(step.id)?.what;
          if (what?.did === "placed") await moves.putBack(act, what, id);
          return;
        }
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
      { mark, follows }: { mark: string; follows?: Follows[] | undefined },
      {
        brought,
        isSeen,
        says,
        stands,
      }: {
        says?: string | undefined;
        stands?: string | undefined;
        brought?: Named | undefined;
        isSeen?: (() => Promise<boolean>) | undefined;
      } = {},
    ) {
      const what: Did = { did: "added", ...record };
      done = steps.add(done, { id: mark, change: mark, what });
      const act: Act = {
        ...{ id: mark, does: "add", what, state: "done", change: mark },
        ...(follows && { follows }),
        ...(stands && { stands }),
      };
      const say = () => void begin({ ...act, ...(says ? { says } : brought && { brought }) });
      if (!isSeen) return say();
      changed();
      // Meanwhile they can have taken it back.
      void isSeen().then((isIt) => !isIt && done.all.some(({ id }) => id === mark) && say());
    },
    /**
     * They write in a record that saves itself, and this names the save. What they wrote before they
     * deleted it is taken back after that.
     */
    wrote(id: string, { isNew, ...record }: Named & { isNew: boolean }) {
      done = steps.wrote(done, { id, what: { did: isNew ? "added" : "changed", ...record } });
      made();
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
      moves.restored();
      undos.clear();
      askAgain();
      changed();
    },
  };
}
export type Acts = ReturnType<typeof createActs>;
