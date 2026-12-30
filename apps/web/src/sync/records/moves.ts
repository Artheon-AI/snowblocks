import type { Act, Kept } from "./act";
import type { Card, Moved } from "./board";
import type { Did, Stood } from "./steps";
import type { Store } from "./store";
import type { CardPlace, EditField, Problem, Putting, RecordData, Requests } from "./types";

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
};
/** One that is on its way, or waits for those before it. */
type Carried = { act: string; to: string; cards: Card[]; from: Map<string, string> };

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
    hold: (by: string, move: Pick<Move, "kind" | "column" | "to">, ids: string[]) => void;
    holdIs: (by: string, state: "slow" | "unknown") => void;
    /** These are saved as this version, or not at all. */
    letGo: (by: string, saved: ReadonlyMap<string, number>, ids?: string[]) => void;
    /** Whether what the record says now is an end, such as a won deal, and what it says then is none. */
    opens: (move: Pick<Move, "kind" | "column" | "to">, was: string | undefined) => boolean;
  };
  boards: {
    show: (move: Moved) => void;
    /** Those that were not moved are where they are now, or where they were. */
    keep: (act: string, kept: Kept[]) => void;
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
  const later = (one: Carried, id: string) =>
    line.slice(line.indexOf(one) + 1).find(({ from }) => from.has(id));

  /** Learn what those say that this page never read. Gives false once nobody needs it any more. */
  async function learn(act: Act, one: Carried, column: string) {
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
    }
    return true;
  }

  async function carry(act: Act, one: Carried, move: Move, free: Promise<unknown>) {
    const { kind, column, to } = move;
    await free;
    const over = (change: Partial<Act>) => {
      line = line.filter((other) => other !== one);
      set(act.id, change);
    };
    if (!(await learn(act, one, column))) return over({});
    const kept: Kept[] = [];
    let cards = one.cards.filter(({ id, place }) => place || one.from.get(id) !== to);
    if (!cards.length) {
      boards.answered(act.id);
      edits.letGo(act.id, new Map());
      over({ state: "done" });
      return steps.ended(act.id);
    }
    // One that was refused leaves the others free, which are asked for once more under a new name.
    for (let operation = act.id; ; operation = crypto.randomUUID()) {
      const all = cards.map(({ id, place }): Putting => {
        const edit: EditField[] = [{ field: column, saw: one.from.get(id) ?? null, want: to }];
        return { kind, id, edit, ...(place && { place }) };
      });
      const answer = await ask(act, () => requests.put(operation, all));
      if (!answer) return over({});
      if (!("problem" in answer)) {
        const { revision, mark } = answer;
        if (revision && mark) store.rely({ revision, mark });
        return saved(answer);
      }
      const found = new Map(answer.problems.map((is) => [is.id ?? all[is.at]?.id ?? "", is]));
      const left = cards.filter(({ id }) => !found.has(id));
      const isOfAll = left.length === cards.length;
      const gone = cards.filter((card) => isOfAll || !left.includes(card));
      const those = gone.map(({ id }): Kept => {
        const { reason = "invalid", changed, saved } = found.get(id) ?? {};
        const now = reason === "changed" && typeof saved === "string" ? saved : undefined;
        return { id, reason, by: changed ?? undefined, now };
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
      const ids = cards.map(({ id }) => id).filter(isNew);
      const what: Did = ids.length
        ? {
            ...{ did: "moved", kind, column, to, ids, stood },
            ...(ids.every((id) => edits.opens(move, one.from.get(id))) && { open: true }),
          }
        : { did: "placed", kind, column, to, ids: cards.map(({ id }) => id), stood };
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
      };
      // Nobody waits for this but the message.
      if (ids.length)
        void boards
          .hidden(move, ids)
          .then((hidden) => set(act.id, { ...rest, ...(hidden && { hidden }) }));
      else set(act.id, rest);
    }
  }

  return {
    move(move: Move) {
      const { kind, column, to, place } = move;
      const from = new Map(
        move.ids.flatMap((id) => {
          const says = move.from?.get(id) ?? textIn(edits.seen(id), column);
          return says === undefined ? [] : [[id, says] as const];
        }),
      );
      const ids = move.ids.filter((id) => place || from.get(id) !== to);
      const id = crypto.randomUUID();
      const isOrder = !!ids.length && ids.every((one) => from.get(one) === to);
      const about = { kind, column, to, ids };
      const what: Did = isOrder ? { did: "placed", ...about } : { did: "moved", ...about };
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
      const one: Carried = { act: id, to, cards, from };
      line.push(one);
      begin(act);
      steps.add(id, what);
      made();
      edits.hold(id, move, ids);
      boards.show({ act: id, kind, to, cards, from });
      const slow = setTimeout(() => edits.holdIs(id, "slow"), SLOW);
      queue(() => carry(act, one, move, free).finally(() => clearTimeout(slow)));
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
