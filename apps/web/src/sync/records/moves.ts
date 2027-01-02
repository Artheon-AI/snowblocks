import type { Act, Filter, Kept } from "./act";
import type { Card, Moved } from "./board";
import type { Also, Did, Stood } from "./steps";
import type { Store } from "./store";
import type {
  CardPlace,
  EditField,
  Problem,
  Putting,
  PutProblem,
  RecordData,
  Requests,
  Undone,
} from "./types";

type StayedField = Undone["stayed"][number];

/** What somebody does with cards of a board. */
export type Move = {
  kind: string;
  column: string;
  /** The one that they dragged comes first, and the others stand below it. */
  ids: string[];
  /** The option that they say then. */
  to: string;
  /** Without one they go on top, like new ones. */
  place?: CardPlace | undefined;
  /** What each said when they saw it. Without it that is what the page knows now. */
  from?: ReadonlyMap<string, string>;
  /** The same cards in the order in which they stood. */
  stood?: string[];
  /** What they say with it. Those that have the option already say only this, if all of them do. */
  also?: Also | undefined;
  /** The day that it is for the workspace, for what the page shows until the server answered. */
  today?: string;
  /** What the list is asked for, if they ticked all of it. */
  filter?: Filter | undefined;
};
/** One that is on its way, or waits for those before it. */
type Carried = {
  act: string;
  to: string;
  cards: Card[];
  from: Map<string, string>;
  /** What each said in the fields of `also`. */
  saw: Map<string, EditField[]>;
};

/** So many can be read at once. */
const BATCH = 100;
/** So long nobody hears nothing before a page says that it still saves. */
const SLOW = 300;

/** Moving the cards of a board: at once on the page, and then as one save, in the order of the drops. */
export function createMoves({
  requests,
  store,
  edits,
  boards,
  begin,
  set,
  ask,
  queue,
  steps,
  made,
  wake,
}: {
  requests: Pick<Requests, "put" | "read">;
  store: Pick<Store, "take" | "rely" | "reread">;
  edits: {
    finish: (id: string) => void;
    settled: (id: string) => Promise<void>;
    seen: (id: string) => RecordData | undefined;
    /** Show a record as it is after the move, until it is known what became of that. */
    hold: (by: string, move: Omit<Move, "ids">, ids: string[]) => void;
    holdIs: (by: string, state: "slow" | "unknown") => void;
    /** These are saved as this version, or not at all. */
    letGo: (by: string, saved: ReadonlyMap<string, number>, ids?: string[]) => void;
    /** Whether what the record says now is an end, such as a won deal, and what it says then is none. */
    opens: (move: Pick<Move, "kind" | "column" | "to">, was: string | undefined) => boolean;
    /** Whether that is an end itself. */
    ends: (move: Pick<Move, "kind" | "column" | "to">) => boolean;
  };
  boards: {
    show: (move: Moved) => void;
    /** Show the cards of the move `of` where they stood, until it is known what became of that. */
    showBack: (act: string, move: { of: string; to: string }) => void;
    /** Those that were not moved are where they are now, or where they were. */
    keep: (act: string, kept: Pick<Kept, "id" | "now">[]) => void;
    /** It was answered, so whatever is read from now on says it. */
    answered: (act: string) => void;
    /** Which of these the board leaves out that somebody looks at. */
    hidden: (move: Pick<Moved, "kind" | "to">, ids: string[]) => Promise<Act["hidden"]>;
  };
  begin: (act: Act) => Act;
  set: (id: string, change: Partial<Act>) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  queue: (go: () => Promise<void>) => void;
  steps: {
    add: (id: string, what: Did) => void;
    about: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
  };
  made: () => void;
  wake: () => void;
}) {
  /** What waits for its turn or for an answer. The first one was moved first. */
  let line: Carried[] = [];
  const textIn = (record: RecordData | undefined, column: string) => {
    const says = (record as Record<string, unknown> | undefined)?.[column];
    return typeof says === "string" ? says : undefined;
  };
  /** What `also` changes in a record. */
  const noted = (id: string, also: Also = {}): EditField[] => {
    const says = edits.seen(id) as Record<string, unknown> | undefined;
    return Object.entries(also).flatMap(([field, want]) => {
      const saw = says?.[field] ?? null;
      return saw === (want ?? null) ? [] : [{ field, saw, want: want ?? null }];
    });
  };
  const later = (one: Carried, id: string) =>
    line.slice(line.indexOf(one) + 1).find(({ from }) => from.has(id));

  /** Learn what those say that this page never read. Gives false once nobody needs it any more. */
  async function learn(act: Act, one: Carried, { column, also }: Move) {
    const unread = one.cards.map(({ id }) => id).filter((id) => !one.from.has(id));
    for (let at = 0; at < unread.length; at += BATCH) {
      const some = unread.slice(at, at + BATCH);
      const answer = await ask(act, () => requests.read(some));
      if (!answer) return false;
      store.take(answer, some);
    }
    for (const id of unread) {
      const says = textIn(edits.seen(id), column);
      if (says !== undefined) one.from.set(id, says);
      one.saw.set(id, noted(id, also));
    }
    return true;
  }

  async function carry(act: Act, one: Carried, move: Move, free: Promise<unknown>) {
    const { kind, column, to } = move;
    const isNoted = act.what.did === "noted";
    await free;
    const over = (change: Partial<Act>) => {
      line = line.filter((other) => other !== one);
      set(act.id, change);
    };
    if (!(await learn(act, one, move))) return over({});
    const kept: Kept[] = [];
    let cards = one.cards.filter(({ id, place }) =>
      isNoted ? one.saw.get(id)?.length : place || one.from.get(id) !== to,
    );
    if (!cards.length) {
      boards.answered(act.id);
      edits.letGo(act.id, new Map());
      over({ state: "done" });
      return steps.ended(act.id);
    }
    // One that was refused leaves the others free, which are asked for once more under a new name.
    for (let operation = act.id; ; operation = crypto.randomUUID()) {
      const all = cards.map(({ id, place }): Putting => {
        // One that only says more names its option too, or it would say that of another one.
        const edit: EditField[] = [
          { field: column, saw: one.from.get(id) ?? null, want: to },
          ...(one.saw.get(id) ?? []),
        ];
        return { kind, id, edit, ...(place && { place }) };
      });
      const worth = all.length > 1 && !isNoted && edits.ends(move);
      const answer = await ask(act, () => requests.put(operation, all, worth));
      if (!answer) return over({});
      if (!("problem" in answer)) {
        const { revision, mark } = answer;
        if (revision && mark) store.rely({ revision, mark });
        return saved(answer);
      }
      const found = new Map<string, PutProblem>();
      for (const is of answer.problems) {
        const id = is.id ?? all[is.at]?.id ?? "";
        // Where it is by now says more than what else changed there.
        if (!found.has(id) || is.field === column) found.set(id, is);
      }
      const left = cards.filter(({ id }) => !found.has(id));
      const isOfAll = left.length === cards.length;
      const gone = cards.filter((card) => isOfAll || !left.includes(card));
      const those = gone.map(({ id }): Kept => {
        const { reason = "invalid", changed, saved, field = column } = found.get(id) ?? {};
        const is = field === column ? saved : to;
        const now = reason === "changed" && typeof is === "string" ? is : undefined;
        const other = field === column ? {} : { field: field ?? undefined };
        return { id, reason, by: changed ?? undefined, now, ...other };
      });
      boards.keep(act.id, those);
      const back = gone.map(({ id }) => id);
      edits.letGo(act.id, new Map(), back);
      back.forEach(store.reread);
      // What they did with a card since counts, and began from what this one did not change.
      for (const keep of those) {
        const next = later(one, keep.id);
        if (next) next.from.set(keep.id, one.from.get(keep.id)!);
        else kept.push(keep);
      }
      if (isOfAll || !left.length) return refused(isOfAll ? answer.problem : undefined);
      cards = chained(
        left.map(({ id }) => id),
        one.cards[0]?.place,
      );
    }

    function refused(problem?: Problem) {
      const why = problem ?? kept[0]?.reason;
      const ids = kept.map(({ id }) => id);
      if (ids.length)
        over({
          ...{ state: "refused", what: { ...act.what, ids } as Did },
          ...(why && { problem: why }),
          ...(!problem && { kept }),
        });
      // Another move of theirs says it already.
      else over({ state: "stopped" });
      steps.ended(act.id);
      wake();
    }
    async function saved(answer: Exclude<Awaited<ReturnType<Requests["put"]>>, undefined>) {
      if ("problem" in answer) return;
      const isNew = (id: string) => one.from.get(id) !== to;
      const places = new Map(answer.records.map(({ id, stood }) => [id, stood]));
      const stood: Stood = (move.stood ?? cards.map(({ id }) => id)).flatMap((id) => {
        const place = isNew(id) ? undefined : places.get(id);
        return place ? [{ id, place }] : [];
      });
      const all = cards.map(({ id }) => id);
      const ids = isNoted ? all : all.filter(isNew);
      const { also } = move;
      const about = { kind, column, to, ...(also && { also }) };
      const what: Did = isNoted
        ? { did: "noted", ...about, ids }
        : ids.length
          ? {
              ...{ did: "moved", ...about, ids, stood },
              ...(ids.every((id) => edits.opens(move, one.from.get(id))) && { open: true }),
            }
          : { did: "placed", ...about, ids: all, stood };
      const change = ids.length ? answer.mark : undefined;
      edits.letGo(act.id, new Map(answer.records.map(({ id, version }) => [id, version])));
      boards.answered(act.id);
      ids.forEach(store.reread);
      steps.about(act.id, what);
      steps.ended(act.id, change ?? act.id);
      wake();
      line = line.filter((other) => other !== one);
      const rest = {
        ...{ state: "done" as const, what, isUnsure: false },
        ...(change && { change }),
        ...(kept.length > 0 && { kept }),
        ...(answer.follows && { follows: answer.follows }),
        ...(answer.sums && { sums: answer.sums }),
      };
      // Nobody waits for this but the message. Of an end it says more than where the card is.
      if (ids.length && !isNoted && !edits.ends(move))
        void boards
          .hidden(move, ids)
          .then((hidden) => set(act.id, { ...rest, ...(hidden && { hidden }) }));
      else set(act.id, rest);
    }
  }

  return {
    move(move: Move) {
      const { kind, column, to, place, also } = move;
      const from = new Map(
        move.ids.flatMap((id) => {
          const says = move.from?.get(id) ?? textIn(edits.seen(id), column);
          return says === undefined ? [] : [[id, says] as const];
        }),
      );
      const others = move.ids.filter((id) => from.get(id) !== to);
      const isNoted = !!also && !others.length;
      const ids = place || isNoted ? move.ids : others;
      const id = crypto.randomUUID();
      const isOrder = !!ids.length && ids.every((one) => from.get(one) === to);
      const about = { kind, column, to, ids, ...(also && { also }) };
      const did = isNoted ? "noted" : isOrder ? "placed" : "moved";
      const what: Did = { did, ...about };
      const act: Act = { id, does: "move", what, state: "waiting", ...(place && { place }) };
      if (!ids.length) {
        // They all are there already.
        if (move.ids.length) begin({ ...act, state: "done" });
        return;
      }
      ids.forEach(edits.finish);
      // Whatever they typed there before goes first. What they type from now on waits for this.
      const free = Promise.all(ids.map(edits.settled));
      const cards = chained(ids, place);
      const saw = new Map(
        ids.flatMap((id) => (edits.seen(id) ? [[id, noted(id, also)] as const] : [])),
      );
      const one: Carried = { act: id, to, cards, from, saw };
      line.push(one);
      begin(act);
      steps.add(id, what);
      made();
      edits.hold(id, move, ids);
      if (!isNoted) boards.show({ act: id, kind, to, cards, from });
      const slow = setTimeout(() => edits.holdIs(id, "slow"), SLOW);
      queue(() => carry(act, one, move, free).finally(() => clearTimeout(slow)));
    },
    /**
     * Show cards where they stood before the move `of`, which an undo takes back. What it gives is
     * called with those that stayed where somebody else put them, or without any if all of them did.
     */
    takeBack({ id: act, what, isAgain }: Act, of: string | undefined) {
      if (what.did !== "moved" || isAgain || !of) return undefined;
      const { column, to, ids } = what;
      boards.showBack(act, { of, to });
      return (stayed: Pick<StayedField, "id" | "field" | "now">[] = ids.map((id) => ({ id }))) => {
        const those = stayed.filter(({ field }) => !field || field === column);
        const now = (is: unknown) => (typeof is === "string" ? is : undefined);
        boards.keep(
          act,
          those.map((one) => ({ id: one.id, now: now(one.now) })),
        );
        boards.answered(act);
      };
    },
    /** Put cards back beside those that they stood beside, the top one first. */
    async putBack(
      act: Act,
      { kind, column, to, stood = [] }: Extract<Did, { stood?: Stood }>,
      operation: string,
    ) {
      boards.show({ act: act.id, kind, to, cards: stood, from: new Map() });
      // Whoever moved it to another column since had a reason.
      const edit = [{ field: column, saw: to, want: to }];
      const all = stood.map(({ id, place }) => ({ kind, id, edit, place }));
      const answer = await ask(act, () => requests.put(operation, all));
      if (!answer) return;
      boards.answered(act.id);
      if ("problem" in answer) {
        const problem = answer.problems[0]?.reason ?? answer.problem;
        return set(act.id, { state: "refused", problem, isUnsure: false });
      }
      if (answer.revision && answer.mark)
        store.rely({ revision: answer.revision, mark: answer.mark });
      set(act.id, { state: "done" });
      wake();
    },
    restored: () => void (line = []),
  };
}
/** The first one goes there, and each of the others below the one before it. */
function chained(ids: string[], place: CardPlace | undefined): Card[] {
  return ids.map((id, at) =>
    place ? { id, place: at ? { below: ids[at - 1]! } : place } : { id, place: undefined },
  );
}
