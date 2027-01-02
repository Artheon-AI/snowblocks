import { createQueue, type Queued } from "@/sync/queue";
import { createAuthors } from "./authors";
import { calledBy, edited, isClash, isLeftOut } from "./columns";
import { addsOne, newName, settled } from "./newcomers";
import type { Store } from "./store";
import type {
  By,
  Column,
  EditField,
  Field,
  Follows,
  Known,
  Problem,
  RecordData,
  RecordName,
  Requests,
} from "./types";
import { createWaiting } from "./waiting";

/** One cell: a record and a column of its kind. */
export type At = { kind: string; id: string; column: string };
/** Text that somebody types and has not left yet. */
type Draft = At & {
  /** The record as it was when they began to change it. Missing until it is read. */
  saw?: RecordData | undefined;
  text: string;
  /** Before it is read: the text goes on after what will be there, and they left the cell. */
  isMore?: boolean;
  isLeft?: boolean;
};
/** Text that somebody left, until it is saved or given up. */
type Edit = Queued & {
  at: At;
  saw: RecordData;
  want: string;
  /** The moves of its record that go first. */
  after?: string[];
  /** What is sent. It stays the same however often it is repeated. */
  fields?: EditField[];
  problem?: Problem;
  /** The record that has the value already. */
  has?: RecordName | undefined;
};
/** Saved, and not read yet. The answer to a save has only the version. */
type Answered = { at: At; fields: EditField[]; version: number };
/**
 * What a move of a card changes, until it is known what became of that. It is no edit of a cell:
 * several records are moved by one save.
 */
type Held = Omit<Answered, "version"> & {
  /** Names the move. */
  by: string;
  state: "saving" | "slow" | "unknown";
};

export type Cell = {
  /** What the person wants there, or what is saved. */
  text: string;
  /** What is saved now. */
  saved: string;
  /** The text is from this person and not known to be saved. */
  state?: "typing" | "saving" | "slow" | "unknown" | "refused" | "conflict" | undefined;
  /** Why it was refused. */
  problem?: Problem | undefined;
  /** The record that has the value already. */
  has?: string | undefined;
  /** Who changed it meanwhile, once that is known. */
  by?: By | undefined;
};

const keyOf = ({ id, column }: At) => `${id} ${column}`;
const cellOf = ({ kind, id, column }: At): At => ({ kind, id, column });
/** Of a record that nobody knows or keeps. */
const bare = (kind: string, id: string, version = 0) => ({ kind, id, version }) as RecordData;

/** Everything that this person did to records and is not known to be saved. */
export function createEdits({
  store,
  fields,
  columnOf,
  isGone,
  isGoneNow,
  learnAnew,
  requests,
  changed,
  made,
  ended,
}: {
  store: Store;
  /** What the records of a kind can say, and could until somebody deleted the field. */
  fields: (kind: string) => Field[];
  columnOf: (at: At) => Column;
  /** Whether somebody deleted the field of this cell. */
  isGone: (at: At) => boolean;
  /** The same, asked anew. */
  isGoneNow: (at: At) => Promise<boolean>;
  /** Read once more what the records of a kind can say. */
  learnAnew: (kind: string) => Promise<void>;
  requests: Pick<Requests, "save" | "history">;
  /** A cell of this record says something else now. */
  changed: (id: string) => void;
  /** This person left something else in a cell. The ID is that of the edit. */
  made: (id: string, at: At) => void;
  /** An edit is over: saved as this change, or it changed nothing, or it was refused. */
  ended: (id: string, change?: string, follows?: Follows[]) => void;
}) {
  let drafts = new Map<string, Draft>();
  let edits: Edit[] = [];
  let answered: Answered[] = [];
  let held: Held[] = [];
  /** What else a save changed, while its edit goes. */
  const follows = new Map<string, Follows[]>();
  const authors = createAuthors({ store, history: requests.history, changed });
  /** The last answer for each cell of a record, so that one that says the same is the same. */
  const cells = new Map<string, Map<string, Cell>>();

  /** The fields of a cell that somebody else changed to something that this person did not want. */
  const clashes = (now: RecordData, at: At, saw: RecordData, want: string) =>
    columnOf(at)
      .edit(saw, want)
      .filter(({ field }) => columnOf(at).fields.includes(field))
      .filter((edit) => isClash(fields(at.kind), now, edit));
  /** Something was typed that this record has no place for, such as a job title without a company. */
  function isNowhere(at: At, saw: RecordData, want: string) {
    const { through, edit, read } = columnOf(at);
    const text = want.trim();
    return !!through && !!text && !edit(saw, text).length && read(saw) !== text;
  }
  const isOther = (at: At, saw: RecordData, want: string) =>
    columnOf(at).edit(saw, want).length > 0 || isNowhere(at, saw, want);
  /** The record with these edits in it. */
  const having = (record: RecordData, all: { fields: EditField[] }[]) =>
    edited(
      fields(record.kind),
      record,
      all.flatMap((edit) => edit.fields),
    );
  const of = <T extends { at: At }>(all: T[], id: string) => all.filter(({ at }) => at.id === id);
  /** What is saved. */
  function savedNow(id: string) {
    const record = store.get(id);
    return record && having(record, of(answered, id));
  }
  /** What the person sees outside the cell in which they type. */
  function seenNow(id: string) {
    const saved = savedNow(id);
    const open = of(edits, id).filter((e) => e.state !== "refused");
    const said = (all: Edit[]) =>
      all.map(({ at, saw, want }) => ({ fields: columnOf(at).edit(saw, want) }));
    return (
      saved &&
      having(saved, [
        ...said(open.filter(({ after }) => !after)),
        ...of(held, id),
        ...said(open.filter(({ after }) => after)),
      ])
    );
  }
  /** The record as far as it says something about this cell. Nothing while its text is left out. */
  const about = (at: At, record: RecordData | undefined) =>
    record && isLeftOut(fields(at.kind), record, columnOf(at)) ? undefined : record;
  const savedIn = (at: At) => about(at, savedNow(at.id));
  const seenIn = (at: At) => about(at, seenNow(at.id));
  const refusedIn = (at: At) =>
    edits.find((e) => e.state === "refused" && keyOf(e.at) === keyOf(at));

  const isUnderWay = (e: Edit) => e.state !== "refused";
  /** What is under way in a record: edits of its cells and moves. */
  const underWay = (id: string) => [
    ...of(edits, id)
      .filter(isUnderWay)
      .map((e) => e.id),
    ...of(held, id).map(({ by }) => by),
  ];
  const waiting = createWaiting(underWay);
  function update(change: (all: Edit[]) => Edit[], saved?: string) {
    const before = edits;
    edits = change(edits);
    const left = edits.filter(isUnderWay);
    for (const e of before) {
      const isOver = isUnderWay(e)
        ? !left.some(({ id }) => id === e.id)
        : !edits.some(({ id }) => id === e.id);
      if (isOver) ended(e.id, saved, follows.get(e.id));
    }
    waiting.free();
    for (const id of new Set([...before, ...edits].map((e) => e.at.id))) changed(id);
  }

  /** What those were called that a save added or found by a new name, until they are read. */
  const newcomers = new Map<string, string>();
  /** They have an ID now, so what waits for this record is about that. */
  function settle(at: At, known: Known) {
    const { id } = at;
    const { is, fields: own } = columnOf(at);
    known.forEach((id, text) => newcomers.set(id, newName(text)!));
    // Another field can have an option of the same name, and that is another one.
    const isMine = (other: At) =>
      other.id === id &&
      (is.type !== "choice" ||
        (!isGone(other) && columnOf(other).fields.some((field) => own.includes(field))));
    const its = <T extends { at: At }>(one: T) => (isMine(one.at) ? settled(one, known) : one);
    answered = answered.map(its);
    for (const [key, draft] of [...drafts]) {
      if (!isMine(draft)) continue;
      const now = settled(draft, known);
      drafts.delete(key);
      drafts.set(keyOf(now), now);
    }
    edits = edits.map(its);
  }

  const queue = createQueue<Edit, Problem>({
    all: () => edits,
    update,
    record: (edit) => edit.at.id,
    ready(edit) {
      // It may have been saved, so it is asked again as it was.
      if (edit.retried) return edit;
      if (edit.after?.some((by) => of(held, edit.at.id).some((one) => one.by === by)))
        return undefined;
      if (isGone(edit.at)) return "field_gone";
      const now = savedIn(edit.at);
      if (!now) return store.isGone(edit.at.id) ? "missing" : undefined;
      if (now.trashed_at) return "trashed";
      if (clashes(now, edit.at, edit.saw, edit.want).length) return "changed";
      if (isNowhere(edit.at, edit.saw, edit.want)) return "nowhere";
      return { ...edit, fields: columnOf(edit.at).edit(edit.saw, edit.want) };
    },
    async send({ id, at, saw, fields }) {
      const answer = await requests.save(id, at.kind, at.id, fields!, saw.version);
      // Nobody needs it any more, see `restored`.
      if (!edits.some((e) => e.id === id)) return undefined;
      if (!answer) return "unknown";
      if ("version" in answer) {
        // The cell shows the new option until the field has it, and so never stands empty between.
        if (columnOf(at).is.type === "choice" && addsOne(fields!.map(({ want }) => want)))
          await learnAnew(at.kind);
        const { revision, mark } = answer;
        if (revision && mark) store.rely({ revision, mark });
        const isRead = (store.get(at.id)?.version ?? 0) >= answer.version;
        if (!isRead) answered = [...answered, { at, fields: fields!, version: answer.version }];
        // Before the next one goes, which can be about somebody whom this one added.
        if (answer.known?.size) settle(at, answer.known);
        if (answer.follows) follows.set(id, answer.follows);
        update((all) => all.filter((e) => e.id !== id), mark);
        follows.delete(id);
        if (!isRead) store.reread(at.id);
        return undefined;
      }
      if (["changed", "missing", "trashed", "erased"].includes(answer.problem)) store.reread(at.id);
      update((all) => all.map((e) => (e.id === id ? { ...e, has: answer.has } : e)));
      // What can be chosen now stands in the field.
      if (answer.problem === "removed") await learnAnew(at.kind);
      // The server was told of its field before this page.
      if (answer.problem === "invalid" && (await isGoneNow(at))) return "field_gone";
      return answer.problem;
    },
    // The save compares fields, so nothing has to be read before it is known what was refused.
    reread: () => Promise.resolve(true),
    reconsider: (_, problem) => Promise.resolve(problem),
    verdict: () => undefined,
    refuse(all, id, problem) {
      const edit = all.find((e) => e.id === id)!;
      const later = all.find((e) => e.id !== id && keyOf(e.at) === keyOf(edit.at));
      // What they typed there since counts, and was made on top of this one.
      if (later)
        return all
          .filter((e) => e !== edit)
          .map((e) => (e === later ? { ...later, saw: edit.saw } : e));
      const refused: Edit = { ...edit, state: "refused", problem, slow: false, retried: false };
      return all.map((e) => (e === edit ? refused : e));
    },
    giveUp: (all, id) => all.filter((e) => e.id !== id),
  });

  function add(at: At, saw: RecordData, want: string) {
    const old = refusedIn(at);
    if (!isOther(at, saw, want)) {
      if (old) queue.discard(old.id);
      return;
    }
    const after = of(held, at.id).map(({ by }) => by);
    const edit: Edit = {
      ...{ id: crypto.randomUUID(), state: "waiting", at, saw, want },
      ...(after.length && { after }),
    };
    queue.add(edit, (all) => {
      const waiting = all.find(
        (e) => e.state === "waiting" && !e.retried && keyOf(e.at) === keyOf(at),
      );
      made(waiting?.id ?? edit.id, at);
      if (waiting) return all.map((e) => (e === waiting ? { ...e, want } : e));
      return [...all.filter((e) => e !== old), edit];
    });
  }

  /** Whether they changed the text, and did not only open the cell. */
  const isTyped = ({ saw, text, ...at }: Draft) => !saw || isOther(at, saw, text);

  function conflictIn(at: At) {
    const draft = drafts.get(keyOf(at));
    if (draft?.saw && isTyped(draft)) {
      const now = seenIn(at);
      return now && clashes(now, at, draft.saw, draft.text);
    }
    const edit = refusedIn(at);
    const now = savedIn(at);
    if (!edit || !now || (edit.problem !== "changed" && edit.problem !== "restored"))
      return undefined;
    return clashes(now, at, edit.saw, edit.want);
  }

  function look(at: At): Cell {
    const column = columnOf(at);
    const [draft, own] = [drafts.get(keyOf(at)), edits.findLast((e) => keyOf(e.at) === keyOf(at))];
    const [saved, seen] = [savedIn(at), seenIn(at)];
    const text = seen ? column.read(seen) : "";
    const clash = conflictIn(at);
    if (clash?.length) void authors.find(at, clash);
    const conflict = !!clash?.length && {
      state: "conflict" as const,
      by: authors.of(at),
    };
    if (draft && isTyped(draft))
      return {
        ...{ text: draft.text, saved: text, state: "typing" },
        ...conflict,
      };
    // A space at the end changes nothing, and they may go on after it.
    if (draft && seen && !column.edit(seen, draft.text).length)
      return { text: draft.text, saved: text };
    // Another place in the same column changes no field, and is not saved yet either.
    const move = of(held, at.id).findLast(
      (one) =>
        one.fields.some(({ field }) => column.fields.includes(field)) ||
        (!one.fields.length && one.at.column === at.column),
    );
    if (move && (!own || own.state === "refused") && move.at.column === at.column)
      return { text, saved: saved ? column.read(saved) : "", state: move.state };
    if (!own) return { text, saved: text };
    const kept = { text: own.want, saved: saved ? column.read(saved) : "" };
    if (own.state !== "refused")
      return {
        // With what others did meanwhile, such as another first name.
        ...{ text: column.isOne ? own.want : text, saved: kept.saved },
        state: own.state === "unknown" || own.retried ? "unknown" : own.slow ? "slow" : "saving",
      };
    // Until it is read again, nobody can say what it was changed to.
    if (own.problem === "changed" && !store.isCurrent(at.id)) return { ...kept, state: "slow" };
    // Whatever else was in the way, first its field has to be there.
    if (isGone(at)) return { ...kept, state: "refused", problem: "field_gone" };
    const refused = { ...kept, state: "refused" as const, problem: own.problem };
    return {
      ...refused,
      has: own.has?.name,
      ...(own.problem === "changed" && { state: "conflict" }),
      ...conflict,
    };
  }

  /**
   * Somebody changed the text in a cell. `isMore` is for whoever goes on with what is there. Before
   * the record is read that is not known, so they go on with it once it is.
   */
  function type(at: At, text: string, isMore = false) {
    const draft = drafts.get(keyOf(at));
    const refused = refusedIn(at);
    // They were told who is not there any more, so what they say now is said of what is there now.
    const before = refused?.problem === "erased" ? undefined : refused?.saw;
    const saw = (draft && isTyped(draft) && draft.saw) || (before ?? seenIn(at));
    if (!saw && store.isGone(at.id)) return;
    const goesOn = !saw && isMore && (draft?.isMore ?? !draft);
    drafts.set(keyOf(at), { ...cellOf(at), saw, text, isMore: goesOn });
    // Maybe nobody else needs all of it.
    if (!saw) store.load();
    changed(at.id);
  }
  /** Somebody left a cell, so what they typed there is saved. */
  function leave(at: At) {
    const draft = drafts.get(keyOf(at));
    if (!draft) return;
    if (!draft.saw) return void drafts.set(keyOf(at), { ...draft, isLeft: true });
    drafts.delete(keyOf(at));
    // A name that somebody emptied is there again.
    if (!columnOf(at).needed || draft.text.trim()) add(cellOf(draft), draft.saw, draft.text.trim());
    changed(at.id);
  }
  /** What they typed in this record before it was read is about this from now on. */
  function begin(id: string, saw: RecordData) {
    for (const draft of [...drafts.values()]) {
      if (draft.id !== id || draft.saw) continue;
      // The first words are not the text that they go on with.
      if (!about(draft, saw)) continue;
      const column = columnOf(draft);
      if (draft.isMore && draft.isLeft) {
        // They never saw what is there. So to them it was empty, and otherwise they are asked.
        const empty = having(saw, [{ fields: column.edit(saw, "") }]);
        drafts.set(keyOf(draft), { ...cellOf(draft), saw: empty, text: draft.text });
      } else {
        const text = `${draft.isMore ? column.read(saw) : ""}${draft.text}`;
        drafts.set(keyOf(draft), { ...cellOf(draft), saw, text });
      }
      if (draft.isLeft) leave(draft);
    }
  }

  return {
    /** The record with what this person did to it. */
    seen: seenNow,
    /** Whether this cell shows a text that is not there yet, because the record came in part. */
    lacks: (at: At) => !!store.get(at.id) && !savedIn(at),
    /** What somebody new is called until they are read. */
    calledNew: (id: string) => newcomers.get(id),
    /** What a cell shows. The same object as before while it says the same. */
    cell: (at: At): Cell => {
      const own = cells.get(at.id) ?? new Map<string, Cell>();
      const [next, last] = [look(at), own.get(at.column)];
      const names = ["text", "saved", "state", "problem", "has", "by"] as const;
      if (last && names.every((name) => last[name] === next[name])) return last;
      cells.set(at.id, own.set(at.column, next));
      return next;
    },
    type,
    leave,
    /** Leave every cell of a record in which somebody typed. */
    finish: (id: string) => [...drafts.values()].filter((draft) => draft.id === id).forEach(leave),
    /** Done once nothing is under way any more that is under way in this record now. */
    settled: waiting.settled,
    /** Show these records with what a move changes. */
    hold(by: string, all: { at: At; fields: EditField[] }[]) {
      const state = held.some((one) => one.state === "unknown") ? "unknown" : "saving";
      held = [...held, ...all.map((one) => ({ ...one, by, state }) as const)];
      all.forEach(({ at }) => changed(at.id));
    },
    /** It takes long. Without an answer to one, those after it wait for that too. */
    holdIs(by: string, state: "slow" | "unknown") {
      const from = held.findIndex((one) => one.by === by);
      if (from < 0) return;
      held = held.map((one, at) =>
        (state === "unknown" ? at >= from : one.by === by && one.state === "saving")
          ? { ...one, state }
          : one,
      );
      held.slice(from).forEach(({ at }) => changed(at.id));
    },
    /** These of a move are saved as this version. The others of these are not. */
    letGo(by: string, saved: ReadonlyMap<string, number>, ids?: string[]) {
      const those = held.filter((one) => one.by === by && (!ids || ids.includes(one.at.id)));
      held = held.filter((one) => !those.includes(one));
      for (const { at, fields } of those) {
        const version = saved.get(at.id);
        if (version !== undefined && (store.get(at.id)?.version ?? 0) < version)
          answered = [...answered, { at, fields, version }];
      }
      waiting.free();
      those.forEach(({ at }) => changed(at.id));
      queue.look();
    },
    /** The cell of an edit that was refused. */
    refused: (id: string) => edits.find((e) => e.id === id && e.state === "refused")?.at,
    /** Say something else in a cell at once, such as another choice. */
    set: (at: At, want: string) => {
      type(at, want);
      leave(at);
    },
    /** Forget what was typed in a cell. */
    cancel: (at: At) => {
      if (drafts.delete(keyOf(at))) changed(at.id);
    },
    /** Of two values, the one that this person typed. They have seen the other one now. */
    keepMine: (at: At) => {
      const draft = drafts.get(keyOf(at));
      const now = draft ? seenIn(at) : savedIn(at);
      const mine = draft ?? refusedIn(at);
      if (!now || !mine) return;
      if (draft) drafts.set(keyOf(at), { ...draft, saw: now });
      else add(at, now, (mine as Edit).want);
      changed(at.id);
    },
    /** The other one. */
    useSaved: (at: At) => {
      drafts.delete(keyOf(at));
      const refused = refusedIn(at);
      if (refused) queue.discard(refused.id);
      changed(at.id);
    },
    /** The record goes for good, with what they typed in it. */
    forget: (id: string) => {
      for (const [key, draft] of drafts) if (draft.id === id) drafts.delete(key);
      for (const edit of of(edits, id)) if (edit.state === "refused") queue.discard(edit.id);
    },
    /** Somebody erased the record. What this person typed is theirs, and the rest of it goes. */
    erased(id: string) {
      for (const [key, draft] of [...drafts]) {
        if (draft.id !== id) continue;
        if (!draft.saw) begin(id, bare(draft.kind, id));
        else if (!isTyped(draft)) drafts.delete(key);
        else drafts.set(key, { ...draft, saw: bare(draft.kind, id, draft.saw.version) });
      }
      const holding = edits.filter(({ has }) => has?.id === id);
      edits = edits.map((edit) => {
        if (holding.includes(edit)) return { ...edit, has: undefined };
        if (edit.at.id !== id) return edit;
        const saw = bare(edit.at.kind, id, edit.saw.version);
        const fields = edit.fields && columnOf(edit.at).edit(saw, edit.want);
        // It was refused because of the trash, and there it is no more.
        const problem = edit.problem === "trashed" && { problem: "missing" as const };
        return { ...edit, saw, ...(fields && { fields }), ...problem };
      });
      answered = answered.filter(({ at }) => at.id !== id);
      held = held.filter(({ at }) => at.id !== id);
      waiting.free();
      holding.forEach(({ at }) => changed(at.id));
    },
    /** Ask again about everything that nobody answered. */
    askAgain: () => {
      if (edits.some((e) => e.state === "unknown")) queue.askAgain();
    },
    /** The records that need a read before anything else does, and all that they say. */
    needed: () => {
      const own = [...drafts.values(), ...[...edits, ...held, ...answered].map(({ at }) => at)];
      // Of whoever is named as the holder of an address the page has to hear when they are erased.
      const holders = edits.flatMap(({ has }) => has ?? []);
      return [...new Set([...own, ...holders].map(({ id }) => id))];
    },
    /** Another version of a record was read. */
    read(id: string) {
      const saw = seenNow(id);
      if (saw) begin(id, saw);
      const version = store.get(id)?.version ?? Infinity;
      if (!store.get(id)) cells.delete(id);
      answered = answered.filter((a) => a.at.id !== id || a.version > version);
      // Somebody else saved the same. That leaves nothing to choose.
      for (const edit of of(edits, id))
        if (edit.state === "refused" && says(edit)) queue.discard(edit.id);
      // Only the trash was in the way, and somebody brought the record or its field back.
      const isRead = store.isCurrent(id);
      if (store.get(id) && !store.get(id)!.trashed_at)
        for (const { problem, at, saw, want } of of(edits, id))
          if (problem === "trashed" || (problem === "field_gone" && isRead && !isGone(at)))
            add(at, saw, want);
      queue.look();
    },
    /** Somebody deleted fields. What was typed there waits, and nothing of it is sent. */
    fieldsWent() {
      for (const draft of [...drafts.values()]) {
        if (!isGone(draft)) continue;
        if (!draft.saw) drafts.set(keyOf(draft), { ...draft, saw: bare(draft.kind, draft.id) });
        leave(draft);
      }
      queue.look();
      // It says another reason now, whatever it waited for.
      new Set(edits.filter(({ at }) => isGone(at)).map(({ at }) => at.id)).forEach(changed);
    },
    /**
     * The database went back to a copy. What was not saved stays with its person, and is not sent
     * by itself. Another ID keeps a late answer away from it. That is also so for what they were
     * typing: the page reads everything anew and closes the cell, so nobody would leave it.
     */
    restored() {
      [answered, held] = [[], []];
      authors.clear();
      const typed = [...drafts.values()].filter(isTyped).map((draft) => {
        const saw = draft.saw ?? bare(draft.kind, draft.id);
        return { at: cellOf(draft), saw, want: draft.text.trim(), problem: undefined };
      });
      drafts = new Map();
      update((all) => {
        const left = new Map<string, Edit>();
        for (const { at, saw, want, problem = "restored" } of [...all, ...typed]) {
          const earlier = left.get(keyOf(at));
          left.set(keyOf(at), {
            ...{ id: crypto.randomUUID(), state: "refused", problem },
            ...{ at, saw: earlier?.saw ?? saw, want },
          });
        }
        return [...left.values()];
      });
    },
    /** The cells with something that is not known to be saved. */
    unsaved(): At[] {
      const typed = [...drafts.values()].filter(isTyped);
      const all = [...typed, ...edits.map((e) => e.at)].map(({ kind, id, column }) => ({
        kind,
        id,
        column,
      }));
      return [...new Map(all.map((at) => [keyOf(at), at])).values()];
    },
    /** Of those, the ones that wait for the person, wherever their row is. */
    needing: (): At[] =>
      edits
        .filter((e) => e.state === "refused" || e.state === "unknown" || e.retried)
        .map((e) => e.at),
    /** What the record of an unsaved cell is called. Nobody keeps the name of one that was erased. */
    nameOf: (at: At) => {
      if (store.isGone(at.id)) return `An erased ${at.kind}`;
      const mine = drafts.get(keyOf(at)) ?? edits.find((e) => keyOf(e.at) === keyOf(at));
      const record = store.get(at.id) ?? mine?.saw;
      return record ? calledBy(record) : "";
    },
  };

  /** Whether the record says already what they wanted. */
  function says({ at, want }: Edit) {
    const now = savedIn(at);
    return !!now && !isOther(at, now, want);
  }
}
export type Edits = ReturnType<typeof createEdits>;
