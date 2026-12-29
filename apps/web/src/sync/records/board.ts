import type { components } from "@snowblocks/api-client";

import type { Listed, Sums } from "./list";
import { createRunner } from "./runner";
import type { Store } from "./store";
import { createTold } from "./told";
import type { Query, Requests } from "./types";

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
  /** The last request for it was not answered. */
  failed: boolean;
};
type Column = Stage & { next: string | undefined };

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
  { requests, store }: { requests: Pick<Requests, "board" | "column">; store: Store },
) {
  const { tell, watch } = createTold();
  const nobody: Listed = {
    ...{ ids: [], isReading: true, isBeginning: false, failed: false, isWaiting: false },
  };
  let columns: Column[] | undefined;
  let now: Boarded = { failed: false };
  let inOrder = nobody;
  /** The kinds whose records decide what is on it. Until the first answer it can be any. */
  let needs: string[] | undefined;

  function set(next: Column[] | undefined, failed: boolean) {
    columns = next;
    now = { ...(next && { stages: next }), failed };
    const open = next?.filter(({ ended }) => !ended);
    inOrder = open
      ? {
          ...{ ...nobody, failed, isReading: false },
          ids: open.flatMap(({ ids }) => ids),
          count: open.reduce((all, { count }) => all + count, 0),
        }
      : { ...nobody, failed, isReading: !failed };
    tell("board");
  }
  const runner = createRunner<Column[]>({
    store,
    read,
    done: (found) => set(found ?? columns, !found),
  });
  /** The first cards of each column, and then as many as are known now. */
  async function read(isLate: () => boolean) {
    const first = await requests.board(query);
    if (!first || isLate()) return undefined;
    store.take(first);
    needs = first.depends_on;
    const found = first.stages.map(columnOf);
    // Somebody waits for the first cards, and the rest only says how it goes on.
    if (!columns) {
      set(found, false);
      // They typed on, and want another board. This one goes on when they come back.
      if (!runner.isShown()) return found;
    }
    const known = new Map(columns?.map(({ stage, ids }) => [stage, ids.length]));
    const all = await Promise.all(found.map((one) => rest(one, known.get(one.stage) ?? 0, isLate)));
    return all.every((one) => !!one) ? all : undefined;
  }
  /** The next cards of a column, until so many are known. */
  async function rest(from: Column, most: number, isLate: () => boolean) {
    let column = from;
    while (column.next) {
      const more = await requests.column(query, column.stage, column.next);
      if (!more || isLate()) return undefined;
      store.rely(more);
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
  async function more(stage: string, most: number) {
    const column = columns?.find((one) => one.stage === stage);
    if (!column?.next) return;
    await runner.more(
      (isLate) => rest(column, most, isLate),
      (found) =>
        set(found ? columns!.map((one) => (one === column ? found : one)) : columns, !found),
    );
  }

  return {
    query,
    get: () => now,
    watch: (changed: () => void) => watch("board", changed),
    /** Follow it while somebody looks at it. */
    show: () => runner.show(),
    isShown: () => runner.isShown(),
    /** Every card that has not ended, one column after the other, for whoever goes through them. */
    order: {
      query,
      get: () => inOrder,
      watch: (changed: () => void) => watch("board", changed),
      show: () => runner.show(),
      reach: () => Promise.resolve(),
    },
    /** Somebody looks at the card at this place of a column. */
    async reach(stage: string, at: number) {
      const known = columns?.find((one) => one.stage === stage)?.ids.length;
      if (known !== undefined && at >= known - NEAR) await more(stage, 0);
    },
    /** Read whatever is missing of a column. Done once it is here, or once nobody answered. */
    readAll: (stage: string) => more(stage, Infinity),
    /** This person deleted these. */
    takeOut(gone: string[]) {
      const those = new Set(gone);
      if (!columns?.some(({ ids }) => ids.some((id) => those.has(id)))) return;
      const left = columns.map((column) => {
        const ids = column.ids.filter((id) => !those.has(id));
        return ids.length === column.ids.length
          ? column
          : { ...column, ids, count: column.count + ids.length - column.ids.length };
      });
      set(left, now.failed);
    },
    /** Records of these kinds changed. */
    hear(kinds: string[]) {
      if (!needs || kinds.some((kind) => needs!.includes(kind))) runner.hear();
    },
    /** Somebody put cards of these stages in another order. */
    arranged(stages: string[]) {
      if (!columns || columns.some(({ stage }) => stages.includes(stage))) runner.hear();
    },
    /** Do not wait for the next attempt. */
    retry: () => {
      if (now.failed) runner.restart();
    },
    /** The database went back to a copy, so nothing of it counts. */
    restart() {
      needs = undefined;
      set(undefined, false);
      runner.restart();
    },
  };
}
export type Board = ReturnType<typeof createBoard>;
