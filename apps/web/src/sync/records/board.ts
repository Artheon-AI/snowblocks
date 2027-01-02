import type { components } from "@snowblocks/api-client";

import type { Day } from "@/lib/days";
import type { Hands } from "@/lib/hands";
import type { Listed, Sums } from "./list";
import { createGate, type Missing } from "./missing";
import { earlier, type DayOfList } from "./new-day";
import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { CardPlace, Query, Requests } from "./types";

type Ended = components["schemas"]["PipelineEnded"];
/** One column of a board. */
export type Stage = {
  /** The ID of its option. */
  stage: string;
  /** How many fit, also those whose ID is not known yet. */
  count: number;
  /** What all of them are worth together. */
  sums: Sums;
  /** Only where something ends, which shows the last three months: all of it, and this month. */
  ended?: Ended | undefined;
  /** The cards that are known, in their order. */
  ids: string[];
  /** Every card is known. */
  isWhole: boolean;
};
export type Boarded = {
  /** Missing until the first answer. */
  stages?: Stage[];
  /** The day for which it stands so, such as for what was won this month. */
  day?: Day | undefined;
  /** The last request for it was not answered. */
  failed: boolean;
  /** As for a list. */
  missing?: Missing[];
};
type Column = Stage & { next: string | undefined };
/** All of it as it was read. */
type Read = {
  columns: Column[];
  /** The how manieth time it was read. */
  began: number;
  /** The day for which the server worked it out, if a day decided anything. */
  day: Day | undefined;
};

export type Card = { id: string; place: CardPlace | undefined };
/** What this person moved, shown on every board until one is read that knows of it. */
export type Moved = {
  /** Names it. */
  act: string;
  kind: string;
  to: string;
  /** Each below the one before it, or on top. */
  cards: Card[];
  /** The column in which each was. */
  from: ReadonlyMap<string, string>;
};
/** Where a card stood before this person moved it. */
type Stood = Card & { stage: string };
/** `after` says how often the board was read when it was known what became of it. */
type Shown = Moved & { after?: number };

/** The columns with a move in them. A card that this board does not show stays away from it. */
export function withMoved(columns: Stage[], { cards, to, from }: Moved): Stage[] {
  const next = new Map(columns.map((column) => [column.stage, { ...column }]));
  const goal = next.get(to);
  const own = new Set(cards.map(({ id }) => id));
  const held = new Map<string, string>();
  for (const { stage, ids } of columns) for (const id of ids) if (own.has(id)) held.set(id, stage);
  const isThere = (id: string) => {
    const was = next.get(held.get(id) ?? from.get(id) ?? "");
    return held.has(id) || (!!was && !was.isWhole);
  };
  const those = cards.filter(({ id }) => isThere(id));
  if (!those.length || !goal) return columns;
  for (const column of next.values())
    if (column.ids.some((id) => own.has(id))) column.ids = column.ids.filter((id) => !own.has(id));
  const top: string[] = [];
  for (const { id, place } of those) {
    const was = next.get(held.get(id) ?? from.get(id)!)!;
    was.count--;
    goal.count++;
    const beside = place && ("below" in place ? place.below : place.above);
    const at = beside ? goal.ids.indexOf(beside) : -1;
    if (at < 0) top.push(id);
    else goal.ids = goal.ids.toSpliced("below" in place! ? at + 1 : at, 0, id);
  }
  goal.ids = [...top, ...goal.ids];
  return columns.map(({ stage }) => next.get(stage)!);
}

/** Where these cards stand, from the top of each column, so that each finds the one above it again. */
function standing(columns: Stage[], cards: Card[]): Stood[] {
  const own = new Set(cards.map(({ id }) => id));
  return columns.flatMap(({ stage, ids }) => {
    const first = ids.find((id) => !own.has(id));
    return ids.flatMap((id, at): Stood[] => {
      if (!own.has(id)) return [];
      const place = at ? { below: ids[at - 1]! } : first ? { above: first } : undefined;
      return [{ id, stage, place }];
    });
  });
}

/** The same board has the same text. Without an order the cards stay where people put them. */
export function plainBoard({ kind, sort, where, any, search }: Query): Query {
  const text = search?.trim();
  const by = (sort ?? []).map(({ field, descending }) => ({ field, descending: !!descending }));
  return {
    ...{ kind, board: true },
    ...(by.length && { sort: by }),
    ...(where?.length && { where }),
    ...(any?.length && { any }),
    ...(text && { search: text }),
  };
}
/** So long the message of a move waits to say that a filter hides it. */
const LONGEST = 3000;
/** Of so many moves it is known where the cards stood. */
const MOST = 50;
/** So close to the last known card of a column the next ones are asked for. */
const NEAR = 500;
const columnOf = ({ next, ended, ...stage }: components["schemas"]["PipelineStage"]): Column => ({
  ...stage,
  ...(ended && { ended }),
  ...{ next: next ?? undefined, isWhole: !next },
});

/**
 * Records in columns by a stage. Like a list it has the order and not the records, and runs again
 * after a record changed of a kind that the answer says it depends on.
 */
export function createBoard(
  query: Query,
  {
    requests,
    store,
    day,
    missing,
  }: {
    requests: Pick<Requests, "board" | "column">;
    store: Store;
    day: DayOfList;
    missing: () => Missing[];
  },
) {
  const { tell, watch } = createTold();
  const nobody: Listed = {
    ...{ ids: [], isReading: true, isBeginning: false, failed: false, isWaiting: false },
  };
  /** As they were read. */
  let columns: Column[] | undefined;
  /** The day of these columns, and the one that the last answer was for. */
  let [shownFor, saidFor] = [undefined, undefined] as (Day | undefined)[];
  /** The cards of another day, while a pointer is about to press one of these. */
  let later: Read | undefined;
  let moves: Shown[] = [];
  /** Where the cards of the last moves stood, by the act. */
  const stood = new Map<string, Stood[]>();
  /** How often it began to be read. */
  let reads = 0;
  /** Who waits until it was read once more. */
  let waiting: { after: number; go: () => void }[] = [];
  let now: Boarded = { failed: false };
  let inOrder = nobody;
  /** The last time that all of it was asked for, nobody answered. */
  let isStale = false;
  /** The kinds whose records decide what is on it. Until the first answer it can be any. */
  let needs: string[] | undefined;

  function set(next: Column[] | undefined, failed: boolean) {
    columns = next;
    const shown = next && moves.reduce<Stage[]>(withMoved, next);
    now = { ...(shown && { stages: shown }), day: shownFor, failed };
    const open = shown?.filter(({ ended }) => !ended);
    inOrder = open
      ? {
          ...{ ...nobody, failed, isReading: false },
          ids: open.flatMap(({ ids }) => ids),
          count: open.reduce((all, { count }) => all + count, 0),
        }
      : { ...nobody, failed, isReading: !failed };
    tell("board");
  }
  const gate = createGate<{ board: Boarded; order: Listed }>(
    missing,
    (missing) => ({
      board: { failed: false, missing },
      order: { ...nobody, isReading: false, missing },
    }),
    (isOpen) => {
      if (isOpen) runner.restart();
      tell("board");
    },
  );
  const runner = createRunner<Read>({
    ...{ store, isAllowed: gate.isOpen },
    read,
    done(found) {
      isStale = !found;
      if (!found) return set(columns, true);
      saidFor = found.day;
      const isOther = !!shownFor && !!found.day && found.day !== shownFor;
      if (isOther && day.isPointing()) {
        later = found;
        set(columns, false);
        day.waits();
      } else take(found);
      day.answered(saidFor);
    },
  });
  function take(found: Read) {
    later = undefined;
    shownFor = found.day;
    forget(found.began);
    set(found.columns, false);
    const those = waiting.filter(({ after }) => after < reads);
    waiting = waiting.filter((one) => !those.includes(one));
    those.forEach(({ go }) => go());
  }
  /** It was read since then, so it says by itself what became of these. */
  const forget = (began: number) =>
    void (moves = moves.filter(({ after }) => after === undefined || after >= began));
  /** The first cards of each column, and then as many as are known now. */
  async function read(isLate: () => boolean): Promise<Read | null | undefined> {
    const began = ++reads;
    const first = await requests.board(query);
    if (!first) return first;
    if (isLate()) return undefined;
    store.take(first);
    needs = first.depends_on;
    const found = first.stages.map(columnOf);
    let its = first.for_day ?? undefined;
    // Somebody waits for the first cards, and the rest only says how it goes on.
    if (!columns) {
      shownFor = its;
      set(found, false);
      // They typed on, and want another board. This one goes on when they come back.
      if (!runner.isShown()) return { columns: found, began, day: its };
    }
    const known = new Map(columns?.map(({ stage, ids }) => [stage, ids.length]));
    // A day can begin between two answers, and then the first one is of the day before.
    const hears = (other: Day | undefined) => void (its = earlier(its, other));
    const all = await Promise.all(
      found.map((one) => rest(one, known.get(one.stage) ?? 0, isLate, hears)),
    );
    if (all.every((one) => !!one)) return { columns: all, began, day: its };
    return all.includes(null) ? null : undefined;
  }
  /** The next cards of a column, until so many are known. */
  async function rest(
    from: Column,
    most: number,
    isLate: () => boolean,
    hears: (day: Day | undefined) => void,
  ) {
    let column = from;
    while (column.next) {
      const more = await requests.column(query, column.stage, column.next);
      if (!more) return more;
      if (isLate()) return undefined;
      store.rely(more);
      hears(more.for_day ?? undefined);
      // A card that moved meanwhile can be in both.
      const ids = [...new Set([...column.ids, ...more.ids])];
      const next = more.next ?? undefined;
      // The number is from another moment. Once every card is here they say it themselves.
      column = {
        ...column,
        ...{ ids, next, isWhole: !next, count: next ? column.count : ids.length },
      };
      if (ids.length >= most) break;
    }
    return column;
  }
  const columnOfStage = (stage: string) => columns?.find((one) => one.stage === stage);
  /** Gives false if nobody answered, or if something else is asked for at this moment. */
  async function more(stage: string, most: number) {
    const column = columnOfStage(stage);
    if (!column?.next) return !!column;
    let isRead = false;
    const hears = (other: Day | undefined) => {
      saidFor = earlier(saidFor, other);
      day.answered(saidFor);
    };
    await runner.more(
      (isLate) => rest(column, most, isLate, hears),
      (found) => {
        isRead = !!found;
        set(found ? columns!.map((one) => (one === column ? found : one)) : columns, !found);
      },
    );
    return isRead;
  }

  return {
    kind: query.kind,
    query,
    get: () => gate.shown()?.board ?? now,
    fieldsChanged: gate.look,
    watch: (changed: () => void) => watch("board", changed),
    /** Follow it while somebody looks at it. */
    show: () => runner.show(),
    isShown: () => runner.isShown(),
    /** Every card that has not ended, one column after the other, for whoever goes through them. */
    order: {
      query,
      get: () => gate.shown()?.order ?? inOrder,
      watch: (changed: () => void) => watch("board", changed),
      show: () => runner.show(),
      reach: () => Promise.resolve(),
    },
    /** Somebody looks at the card at this place of a column. */
    async reach(stage: string, at: number) {
      const known = columns?.find((one) => one.stage === stage)?.ids.length;
      if (known !== undefined && at >= known - NEAR) await more(stage, 0);
    },
    /** Read whatever is missing of a column. Gives false if nobody answered. */
    async readAll(stage: string) {
      do {
        // The board can be on its way, and then it brings another column.
        await runner.idle();
        // A colleague can have added one that nobody here knows of.
        if (isStale) return (runner.restart(), false);
        if (!(await more(stage, Infinity))) return false;
      } while (!columnOfStage(stage)?.isWhole);
      return true;
    },
    /** This person deleted these. */
    takeOut(gone: string[]) {
      const those = new Set(gone);
      moves = moves.map((move) => ({
        ...move,
        cards: move.cards.filter(({ id }) => !those.has(id)),
      }));
      const left = (all: Column[]) =>
        all.map((column) => {
          const ids = column.ids.filter((id) => !those.has(id));
          return ids.length === column.ids.length
            ? column
            : { ...column, ids, count: column.count + ids.length - column.ids.length };
        });
      if (later) later = { ...later, columns: left(later.columns) };
      if (columns?.some(({ ids }) => ids.some((id) => those.has(id))))
        set(left(columns), now.failed);
    },
    /** This person moved cards, which is seen at once. */
    showMoved(move: Moved) {
      if (move.kind !== query.kind) return;
      stood.set(move.act, standing(now.stages ?? [], move.cards));
      if (stood.size > MOST) stood.delete(stood.keys().next().value!);
      moves = [...moves, move];
      set(columns, now.failed);
    },
    /** This person takes back a move, and its cards are where they stood at once. */
    showBack(act: string, { of, to }: { of: string; to: string }) {
      const others = now.stages?.filter(({ stage }) => stage !== to) ?? [];
      // Whoever moved one on meanwhile had a reason.
      const isElsewhere = (id: string) => others.some(({ ids }) => ids.includes(id));
      const cards = (stood.get(of) ?? []).filter(
        ({ id, stage }) => stage !== to && !isElsewhere(id),
      );
      stood.delete(of);
      if (!cards.length) return;
      const { kind } = query;
      const from = new Map(cards.map(({ id }) => [id, to]));
      const back = [...new Set(cards.map(({ stage }) => stage))].map((to) => {
        return { act, kind, to, cards: cards.filter(({ stage }) => stage === to), from };
      });
      moves = [...moves, ...back];
      set(columns, now.failed);
    },
    /** Some of a move stay where they were, or where somebody else put them. */
    keep(act: string, kept: { id: string; now?: string | undefined }[]) {
      if (!moves.some((one) => one.act === act)) return;
      // Whatever they did with these cards since stays on top of it.
      moves = moves.flatMap((move): Shown[] => {
        if (move.act !== act) return [move];
        const isKept = ({ id }: Card) => kept.some((one) => one.id === id);
        const elsewhere = kept.flatMap(({ id, now }): Shown[] =>
          now === undefined || !move.cards.some((card) => card.id === id)
            ? []
            : [{ ...move, act: "", to: now, cards: [{ id, place: undefined }], after: reads }],
        );
        return [...elsewhere, { ...move, cards: move.cards.filter((card) => !isKept(card)) }];
      });
      set(columns, now.failed);
      runner.restart();
    },
    /** It is known what became of a move, so what is read from now on says it. */
    answered(act: string) {
      moves = moves.map((one) => (one.act === act ? { ...one, after: reads } : one));
      runner.restart();
    },
    /** Which of the cards that were moved to this column a filter or the search leaves out. */
    async hidden(to: string, ids: string[]) {
      const { where = [], any, search } = query;
      const [first] = where;
      const isWhole = !any && !search && where.length < 2 && (!first || first.is === "is_not");
      if (isWhole || !runner.isShown()) return undefined;
      const after = reads;
      await Promise.race([
        new Promise<void>((go) => waiting.push({ after, go })),
        new Promise((go) => setTimeout(go, LONGEST)),
      ]);
      const there = columns?.find(({ stage }) => stage === to);
      if (!there?.isWhole || reads === after) return undefined;
      const count = ids.filter((id) => !columns!.some((one) => one.ids.includes(id))).length;
      return count ? { by: search ? ("search" as const) : ("filter" as const), count } : undefined;
    },
    /** This person changed what is on it, so they wait for no pause. */
    refresh: () => runner.restart(),
    forDay: () => saidFor,
    askAgain: () => runner.hear(),
    /** Show the cards of another day, once no pointer is about to press one. */
    turn(hands: Hands) {
      if (!later) return true;
      if (!hands.rest()) return false;
      take(later);
      return true;
    },
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (!needs || kinds.some((kind) => needs!.includes(kind))) runner.hear();
    },
    /** Somebody put cards of these stages in another order. */
    arranged(stages: string[]) {
      if (!columns || columns.some(({ stage }) => stages.includes(stage))) runner.hear();
    },
    reached: runner.reached,
    /** Somebody does not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      needs = later = undefined;
      shownFor = saidFor = undefined;
      moves = [];
      stood.clear();
      set(undefined, false);
      runner.restart();
    },
  };
}
export type Board = ReturnType<typeof createBoard>;
