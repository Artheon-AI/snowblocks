import { isOver, isThere, withoutValuesOf, type Act, type Erasing, type Setting } from "./act";
import type { At } from "./edits";
import { createFinishing, isDone, type Rows } from "./finishing";
import { createMoves, type Move } from "./moves";
import { createOptionActs } from "./option-acts";
import { createSetting } from "./setting";
import * as steps from "./steps";
import type { Back, Did, Step } from "./steps";
import type { Store } from "./store";
import type { Undos } from "./undos";
import type {
  Column,
  Follows,
  Named,
  OptionChange,
  PartOfRun,
  RecordData,
  Requests,
} from "./types";

/** The server takes so many records as one change. */
export const MOST_AT_ONCE = 500;
/** So many that are over are remembered. */
const MOST = 50;
/** After taking these back the records are where they were. */
const stays: Did["did"][] = ["moved", "noted", "changed", "set", "part", "option", "field"];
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
  changeIn,
  isGone,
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
  edits: Parameters<typeof createMoves>[0]["edits"] &
    Parameters<typeof createFinishing>[0]["edits"] & {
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
    };
  columnOf: (at: Pick<At, "kind" | "column">) => Column | undefined;
  changeIn: Parameters<typeof createSetting>[0]["changeIn"];
  isGone: Parameters<typeof createSetting>[0]["isGone"];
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
  rows: Rows;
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
  const checking = new Map<string, () => void>();

  const isHere = ({ id }: Act) => all.some((act) => act.id === id);
  const now = (id: string) => all.find((act) => act.id === id);
  function set(id: string, change: Partial<Act>) {
    all = all.map((act) => (act.id === id ? { ...act, ...change } : act));
    changed();
  }
  /** Somebody reads elsewhere what became of it, or nobody has to. */
  function drop(id: string) {
    all = all.filter((one) => one.id !== id);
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

  async function move(
    does: "delete" | "restore",
    records: Named[],
    what: Did,
    id: string = crypto.randomUUID(),
  ) {
    const act = begin({ id, does, what, state: "waiting" });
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

  /**
   * Erase a record for good. Nothing of it stays on this page either, and nobody undoes it. What
   * they did before that stays as well, so that an undo right after it does not surprise anybody.
   */
  async function erase(record: Named, { called, saw, erased, refused }: Erasing = {}) {
    const what: Did = { did: "erased", ...record };
    const act = begin({
      ...{ id: crypto.randomUUID(), does: "erase", what, state: "waiting" },
      ...(called && { called }),
    });
    done = steps.add(done, { id: act.id, what });
    made();
    const answer = await ask(act, () => requests.erase(act.id, record.id, saw));
    if (!answer) return;
    if ("problem" in answer) {
      done = steps.dropped(done, act.id);
      if (refused?.(answer.problem)) return drop(act.id);
      return set(act.id, { state: "refused", problem: answer.problem });
    }
    // The page of the record is there until the next line.
    erased?.();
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
      const stop = stopping.has(act.id) ? now(act.id)?.undone?.job?.id : undefined;
      const answer = await ask(act, () => requests.undo(act.id, target, part, stop));
      if (!answer) return;
      if ("problem" in answer) {
        done = steps.dropped(done, act.id);
        undos.delete(target);
        over?.();
        return set(act.id, { state: "refused", problem: answer.problem });
      }
      const { revision, mark, linked, people, left, records } = answer;
      store.take({ revision, mark, records: [], linked, people });
      const by = part ? answer.change : answer.undo;
      const change = records && by ? { change: by } : {};
      // Whatever it did not change is nothing that can be taken back.
      if (!left) undos.delete(target);
      const isOfTeam = !!answer.options?.length || !!answer.shapes?.length;
      if (!left && !records && !isOfTeam) done = steps.dropped(done, act.id);
      // The history knows a part by the change that took it back.
      else if (part && by) done = steps.saved(done, act.id, by);
      const stopped = answer.job
        ? answer.job.state === "stopped" || answer.job.state === "failed"
        : stopping.has(act.id);
      const state = !left ? "done" : stopped ? "stopped" : "doing";
      // Whoever has the records says what they are called, for as long as they are there.
      set(act.id, { state, undone: { ...answer, linked: [], people: [] }, ...change });
      if (answer.job && state === "doing") {
        // Progress does not refresh lists. Stop wakes the request immediately.
        if (stopping.has(act.id)) continue;
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 2000);
          checking.set(act.id, () => {
            clearTimeout(timer);
            resolve();
          });
        });
        checking.delete(act.id);
        continue;
      }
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
  /** What the parts below say of the steps of this person. */
  const told = {
    add: (id: string, what: Did) => void (done = steps.add(done, { id, what })),
    about: (id: string, what: Did) => void (done = steps.about(done, id, what)),
    ended,
  };
  const moves = createMoves({
    ...{ requests, store, edits, boards, begin, set, ask, queue, made, wake },
    steps: told,
  });
  const complete = createFinishing({
    ...{ requests, store, edits, rows, begin, set, ask, made, wake },
    steps: told,
  });
  const editAll = createSetting({
    ...{ requests, store, edits, changeIn, isGone, begin, set, drop, ask, made, wake },
    steps: told,
  });
  const changeOption = createOptionActs({
    ...{ requests, store, options, boards, begin, set, drop, ask, queue, made, wake },
    steps: told,
    isInLine: () => inLine > 0,
  });
  /** Take back a drop within a column, which the history does not know. */
  function putBack({ what }: Step) {
    if (what.did !== "placed") return;
    const id = crypto.randomUUID();
    const act = begin({ id, does: "undo", what, state: inLine ? "waiting" : "doing" });
    made();
    queue(() => moves.putBack(act, what, id));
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
    if (act.undone?.job && act.target) {
      // Stopping ended that job. A new undo settles only what is left.
      undos.delete(act.target);
      undo(act.target, act.what);
      return;
    }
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
  function ended(id: string, change?: string, follows?: Follows[], joined?: string) {
    const what = done.all.find((step) => step.id === id)?.what;
    // What a cell says is seen there, but not what else is different because of it.
    if (change && what && follows?.some(({ fields }) => fields.length))
      begin({ id: change, does: "edit", what, state: "done", change, follows });
    if (change) done = steps.saved(done, id, change, joined);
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
    /** Finish something that can be done, or open it again. Gives the ID of that. */
    complete: (record: Named, isDone: boolean) => {
      const id = crypto.randomUUID();
      void complete(id, [record], { did: isDone ? "finished" : "reopened", ...record });
      return id;
    },
    /** Finish up to `MOST_AT_ONCE` of a kind as one change. Those that are done stay as they are. */
    completeAll: (records: Named[]) => {
      const id = crypto.randomUUID();
      const [first] = records;
      const ids = records.map((record) => record.id);
      if (first) void complete(id, records, { did: "completed", kind: first.kind, ids });
      return id;
    },
    delete: (record: Named) => void move("delete", [record], { did: "deleted", ...record }),
    /**
     * Delete up to `MOST_AT_ONCE` records as one change. `called` is what people call several of
     * them, and `isCounted` says the same of a single one instead of its name. Gives the ID of that.
     */
    deleteAll: (records: Named[], called: string, isCounted = false) => {
      const [first] = records;
      if (!first) return undefined;
      const id = crypto.randomUUID();
      const ids = records.map(({ id }) => id);
      const isOne = records.length === 1 && !isCounted;
      const what: Did = isOne ? { did: "deleted", ...first } : { did: "trashed", ids, called };
      void move("delete", records, what, id);
      return id;
    },
    /**
     * Say this in one cell of up to `MOST_AT_ONCE` records, as one change. Those that cannot say it
     * stay as they are. Gives the ID of that, unless it moves cards of a board.
     */
    editAll: (
      records: string[],
      { kind, column }: Pick<At, "kind" | "column">,
      want: string,
      { isNamed = false, ...how }: Setting = {},
    ) => {
      if (!records.length) return undefined;
      if (isOfBoard({ kind, column })) {
        moves.move({ kind, column, ids: records, to: want });
        return undefined;
      }
      const id = crypto.randomUUID();
      const { label = "Value" } = columnOf({ kind, column }) ?? {};
      const what = { did: "set" as const, kind, column, label, want, ids: records };
      void editAll(id, { ...what, ...(isNamed && { isNamed }) }, how);
      return id;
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
    /**
     * They changed the fields of the team, which the history calls this. A message says it where it
     * `does` something that is not seen by itself.
     */
    changedField: (change: string, what: Extract<Did, { did: "field" }>, does?: Act["does"]) => {
      done = steps.add(done, { id: change, change, what });
      made();
      // Nobody takes back that something was erased.
      const ends = steps.isErased(what) ? {} : { change };
      if (does) begin({ id: change, does, what, state: "done", ...ends });
    },
    /** They changed something else that holds for everybody, which `back` takes back. */
    changedSetting: (called: string, back: Back) => {
      const id = crypto.randomUUID();
      done = steps.add(done, { id, change: id, what: { did: "setting", called }, back });
      made();
    },
    restore: (record: Named) => void move("restore", [record], { did: "restored", ...record }),
    erase: (record: Named, how?: Erasing) => void erase(record, how),
    forget,
    undo,
    undoPart,
    /** What this person did last here, as long as it can be taken back. */
    lastStep: () => steps.last(done)?.id,
    /** Take back what this person did last on this page. Says whether there was anything. */
    undoLast: (): boolean => {
      const step = steps.last(done);
      // Nothing brings back what was erased, and nobody asked for what was before it.
      if (!step || steps.isErased(step.what)) return false;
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
        drop(id);
      });
      return true;
    },
    /** Finish with the changes that the server is at. */
    stop: (id: string) => {
      stopping.add(id);
      checking.get(id)?.();
    },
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
