import type { At } from "./edits";
import type { CardPlace, Named, Problem } from "./types";

/** Beside which card one stood before somebody moved it, the top one first. */
export type Stood = { id: string; place: CardPlace }[];
/** What somebody says with an option, by the field, such as why a deal was lost. */
export type Also = Record<string, unknown>;
type Cards = {
  kind: string;
  column: string;
  to: string;
  ids: string[];
  stood?: Stood;
  also?: Also;
};
/** What was done, as far as a message needs it to name it. */
export type Did =
  | ({ did: "added" | "deleted" | "restored" | "erased" | "changed" } & Named)
  | { did: "edited"; at: At }
  /** Something that can be done, such as a task. */
  | ({ did: "finished" | "reopened" } & Named)
  /** Several of them as one change, even if only one of them was not done before. */
  | { did: "completed"; kind: string; ids: string[] }
  /** Several records that went to the trash as one change, such as "contacts". */
  | { did: "trashed"; ids: string[]; called: string }
  /** The same value in one cell of several records, such as another owner. */
  | {
      did: "set";
      kind: string;
      column: string;
      /** What the cell is called, for as long as a message says it. The field can be gone by then. */
      label: string;
      want: string;
      ids: string[];
      isNamed?: boolean;
    }
  /** Something that the server does to more records than one save takes, by itself and in parts. */
  | {
      did: "large";
      kind: string;
      /** The fields that it sets, by what the records call them. Without any they go to the trash. */
      fields: string[];
      records: number;
    }
  /** Cards of a board in another column. All of them had ended before, if they are `open` again. */
  | ({ did: "moved"; open?: boolean } & Cards)
  /** Something else that goes with the option that they have, and keep. */
  | ({ did: "noted" } & Cards)
  /** Cards at another place of their column. The history knows nothing of it. */
  | ({ did: "placed" } & Cards)
  /** An option of the team. `gave` is what its records got, if they are not empty there now. */
  | {
      did: "option";
      list: string;
      name: string;
      what: "added" | "edited" | "moved" | "removed";
      records?: number;
      gave?: string | undefined;
      isEmpty?: boolean | undefined;
    }
  /** A field that the team added to a kind of record. */
  | {
      did: "field";
      kind: string;
      name: string;
      /** What its records call it, where this page did it. */
      key?: string;
      what: "added" | "edited" | "removed" | "restored" | "erased";
    }
  /** Something else that holds for the whole workspace, such as "the currency". */
  | { did: "setting"; called: string }
  /** One change of several records. */
  | { did: "save"; records: number }
  /** Everything that an agent did in one go. It has a name where somebody saw the line about it. */
  | { did: "run"; changes: number; agent?: string }
  /** Of that only what is on one record, or in one field of it. */
  | ({ did: "part"; field?: string } & Named);

/** One thing that this person did on this page, and can take back. */
export type Step = {
  /** Names it before the server does. */
  id: string;
  what: Did;
  /** What the history calls it. Missing until it is saved. */
  change?: string;
  /** First mark, even when another page wrote the intervening saves. */
  joined?: string;
  /** It is an undo of `what`. */
  isUndo?: boolean;
  /** Takes back what is in no history. Nothing comes back when there was no answer. */
  back?: Back;
};
export type Back = () => Promise<{ problem?: Problem } | undefined>;
export type Steps = {
  /** The last one was done last. */
  all: Step[];
  /** By the ID of an undo, the step that it took out or put in again. */
  undos: Record<string, { step: Step; isIn: boolean }>;
};
export const none: Steps = { all: [], undos: {} };
const MOST = 50;

/** The whole records that this names. */
export const idsOf = (what: Did) => ("id" in what ? [what.id] : "ids" in what ? what.ids : []);
/** Nothing brings back what was erased. */
export const isErased = (what: Did) =>
  what.did === "erased" || (what.did === "field" && what.what === "erased");
/** Whether this names the record. */
export const isAbout = (what: Did, id: string) =>
  "id" in what ? what.id === id : what.did === "edited" && what.at.id === id;
const without = (all: Step[], id: string) => all.filter((step) => step.id !== id);
export const last = ({ all }: Steps) => all.at(-1);
/** Something was done, or done again. Then it is the last one. */
export const add = (steps: Steps, step: Step): Steps => ({
  ...steps,
  all: [...without(steps.all, step.id), step].slice(-MOST),
});
/**
 * What somebody wrote is saved by itself. Where they already deleted the record, they wrote it
 * before that, and take it back after that.
 */
export function wrote(steps: Steps, step: Step): Steps {
  const at = steps.all.findIndex(
    ({ what, change }) => !change && what.did === "deleted" && isAbout(step.what, what.id),
  );
  return at < 0 ? add(steps, step) : { ...steps, all: steps.all.toSpliced(at, 0, step) };
}
/** The server saved it, and this is what the history calls it. */
export function saved(steps: Steps, id: string, change: string, joined?: string): Steps {
  const prior = joined && steps.all.find((step) => (step.joined ?? step.change) === joined);
  const all = prior ? without(steps.all, prior.id) : steps.all;
  return {
    ...steps,
    all: all.map((step) => {
      if (step.id !== id) return step;
      return { ...step, change, ...(joined && { joined }), what: prior ? prior.what : step.what };
    }),
  };
}
/** It turned out to be about less than this person asked for. */
export const about = (steps: Steps, id: string, what: Did): Steps => ({
  ...steps,
  all: steps.all.map((step) => (step.id === id ? { ...step, what } : step)),
});
export const dropped = (steps: Steps, id: string): Steps => ({
  ...steps,
  all: without(steps.all, id),
});

/** The record was erased, so nothing about it can be taken back. */
export const forgotten = (steps: Steps, id: string): Steps => ({
  ...steps,
  // That it was erased stays, and nothing before that is taken back in its place.
  all: steps.all.filter((step) => step.what.did === "erased" || !isAbout(step.what, id)),
});

/**
 * Somebody takes back a change, wherever they pressed it, with an undo of this ID. A step goes. It
 * comes back when that undo is undone, because it counts again then. Taking back anything else is
 * a step itself. `isAgain` says that `what` counts again after it.
 */
export function undone(
  steps: Steps,
  { change, what }: { change: string; what: Did },
  by: string,
): { steps: Steps; what: Did; isAgain: boolean } {
  const own = steps.all.find((step) => step.change === change);
  const known = own ? { step: own, isIn: true } : steps.undos[change];
  if (!known)
    return { steps: add(steps, { id: by, change: by, what, isUndo: true }), what, isAgain: false };
  const { step, isIn } = known;
  const next = isIn ? dropped(steps, step.id) : add(steps, step);
  return {
    steps: { ...next, undos: { ...steps.undos, [by]: { step, isIn: !isIn } } },
    what: step.what,
    isAgain: isIn === !!step.isUndo,
  };
}
