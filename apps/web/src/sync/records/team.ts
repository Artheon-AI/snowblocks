import type { At } from "./edits";
import { createFields } from "./fields";
import { createFilled } from "./filled";
import { createGoneFields } from "./gone-fields";
import { createColumns } from "./known-columns";
import type { Store } from "./store";
import type { createTold } from "./told";
import type { Counted, Kind, Requests } from "./types";
import { choiceIn, countUses, usesOf, type Place, type Uses } from "./uses";

/**
 * What the records of each kind can say: now, before somebody deleted a field of the team, and the
 * deleted ones that can still come back.
 */
export function createTeam({
  kinds,
  requests,
  store,
  told,
  changed,
  went,
}: {
  kinds: Kind[];
  requests: Pick<Requests, "fields" | "trashedFields" | "countedFields" | "history" | "list">;
  store: Pick<Store, "get" | "history" | "outdate">;
  told: ReturnType<typeof createTold>;
  /** The fields of a kind are others. */
  changed: () => void;
  /** Somebody deleted some of them. */
  went: () => void;
}) {
  const kindOf = (id: string) => store.get(id)?.kind;
  const learning = createFields({
    ask: requests.fields,
    isWatched: () => told.isWatched("fields"),
    learned(kind, before, now) {
      const is = gone.learned(kind, before, now);
      if (is.went) went();
      // What was read while it was gone does not have its values.
      if (is.back) store.outdate(kind);
    },
    told: changed,
  });
  const { fields } = learning;
  const trashed = createFields({
    ask: requests.trashedFields,
    isWatched: () => told.isWatched("trashed"),
    told: () => told.tell("trashed"),
  });
  const gone = createGoneFields({
    ...{ kinds, fields, kindOf, history: requests.history },
    told: () => told.tell("fields"),
  });
  const counts = new Map<string, ReturnType<typeof createFilled<Counted>>>();
  /** The same for the options of a choice, by the place that has them. */
  const uses = new Map<string, ReturnType<typeof createFilled<Uses>> & Place>();
  const everyCount = () => [...counts.values(), ...uses.values()];
  /** Those in the trash, where somebody asked for them once. */
  const trashedAnew = (kind: string) =>
    trashed.fields.has(kind) ? trashed.learnAnew(kind) : Promise.resolve();
  return {
    ...learning,
    learnAnew: async (kind: string) => {
      await Promise.all([learning.learnAnew(kind), trashedAnew(kind)]);
    },
    allAgain() {
      learning.allAgain();
      trashed.allAgain();
    },
    /** The server can be reached again. */
    reached() {
      learning.reached();
      trashed.reached();
      everyCount().forEach((one) => one.reached());
    },
    column: createColumns({ kinds, fields, kindOf }),
    gone,
    /** Whether somebody deleted the field of a cell, asked anew. Only those of the team can go. */
    isGoneNow: async (at: Pick<At, "kind" | "column">) => {
      if (gone.isOfTeam(at)) await learning.learnAnew(at.kind);
      return !!gone.of(at);
    },
    /** What the page shows of the fields of the team. */
    shown: {
      /** What a cell is about, also while its field is gone. */
      columnOnce: gone.column,
      /** What is known of a field that somebody deleted while this page had it. */
      goneField: gone.look,
      /** The fields of a kind that are in the trash. */
      trashedFields: (kind: string) => trashed.fields.get(kind),
      hasNoTrashed: (kind: string) => trashed.hasFailed(kind),
      learnTrashed: trashed.learn,
      watchTrashed: (changed: () => void) => told.watch("trashed", changed),
      /** On how many records of a kind each field says something. */
      filled(kind: string) {
        const ask = () => requests.countedFields(kind);
        const one = counts.get(kind) ?? createFilled({ ask, store });
        counts.set(kind, one);
        return one;
      },
      /** How many records have each option of a choice. */
      uses(place: Place) {
        const name = `${place.kind} ${place.field}`;
        const choice = () => choiceIn(fields.get(place.kind), place);
        const ask = () => {
          const is = choice();
          return is ? countUses(requests.list, place, is) : Promise.resolve(undefined);
        };
        const one = uses.get(name) ?? { ...createFilled({ ask, store }), ...place };
        uses.set(name, one);
        return one;
      },
      /** How many have this one, with those in the trash. Nothing if nobody answers. */
      usesOf: (place: Place, id: string) => usesOf(requests.list, place, id),
    },
    /** Records of these kinds changed. */
    hear(heard: string[]) {
      counts.forEach((one, kind) => heard.includes(kind) && one.hear());
      uses.forEach((one) => heard.includes(one.kind) && one.hear());
    },
    /** The database went back to a copy. */
    restored() {
      gone.clear();
      for (const kind of fields.keys()) void learning.learn(kind);
      for (const kind of trashed.fields.keys()) void trashed.learn(kind);
      everyCount().forEach((one) => one.restart());
    },
  };
}
