import type { At } from "./edits";
import type { Left } from "./for-many";
import type { Did } from "./steps";
import type {
  By,
  CardPlace,
  Follows,
  Job,
  Named,
  OptionRefused,
  PartOfRun,
  Problem,
  PutProblem,
  Query,
  Sums,
  TakenValue,
  Undone,
} from "./types";

/** A card that stays where somebody else put it, or that cannot go there. */
export type Kept = {
  id: string;
  reason: PutProblem["reason"];
  /** Who was first, and where it is now. */
  by?: By | undefined;
  now?: string | undefined;
  /** What was refused, if it is not the column but something that was said with it. */
  field?: string | undefined;
};
/** Something that this person did to whole records, or took back. */
export type Act = {
  /** Names the operation, and an undo in the history as well. A repeat has the same. */
  id: string;
  does: "add" | "edit" | "move" | "finish" | "delete" | "restore" | "erase" | "undo";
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
  /** Of the run only this. */
  part?: PartOfRun;
  undone?: Undone;
  /** The server does it by itself, and this is how far it is. */
  job?: Job;
  /** This person wants it to end. */
  isStopping?: boolean;
  /** So many records fit by now, which are others than this person was told. */
  fits?: number;
  /** What the history calls it, if it changed anything. */
  change?: string;
  /** The addresses that a record came back without. */
  taken?: TakenValue[];
  /** Another record that was added with it, such as the company of a new contact. */
  brought?: Named;
  /** Others that changed because of it, such as a company that is a customer now. */
  follows?: Follows[];
  /** Open deals that it left without a next step. */
  leaves?: string[];
  /** What the cards that now have an end are worth together. */
  sums?: Sums;
  /** What the page says of a new one, if that is more than that it is added. */
  says?: string;
  /** The option that a new one begins with on its board. */
  stands?: string;
  /** Where the first card of a move was dropped. */
  place?: CardPlace;
  /** Cards that did not move, because somebody else was first or their stage is gone. */
  kept?: Kept[];
  /** So many of several records stay as they are, and why. */
  left?: { why: Left; count: number }[];
  /** So many of the cards are not on the board any more, because this leaves them out. */
  hidden?: { by: "filter" | "search"; count: number };
};

/** An address that somebody did not get back, without naming this one as its holder. */
const unheldBy = <T extends Pick<TakenValue, "has">>(one: T, id: string): T =>
  one.has?.id === id ? { ...one, has: null } : one;
/** What an undo said, without what stayed of a field of this record. */
function leftOf(undone: Undone, id: string): Undone {
  const left = undone.stayed.filter((one) => !one.field || one.id !== id);
  const gone = undone.stayed.length - left.length;
  const stayed = left.map((one) => unheldBy(one, id));
  return { ...undone, stayed, stayed_count: undone.stayed_count - gone };
}
/** The same without what it says of the values of this record, which is erased. */
export const withoutValuesOf = ({ undone, taken, ...act }: Act, id: string): Act => ({
  ...act,
  ...(undone && { undone: leftOf(undone, id) }),
  ...(taken && { taken: taken.map((one) => unheldBy(one, id)) }),
});

/** Whether nothing of it is under way any more. */
export const isOver = ({ state }: Act) =>
  state === "done" || state === "refused" || state === "stopped";
/** Whether the records are there after it, and not in the trash. */
export function isThere({ what: { did }, does, isAgain }: Act) {
  const isUndone = does === "undo" && !isAgain;
  if (did === "added" || did === "restored") return !isUndone;
  return (did === "deleted" || did === "trashed") && isUndone;
}

/** Whether it can be lost when this page goes away. What the server does by itself cannot. */
export const isUnsaved = (act: Act) => !isOver(act) && !act.job;

/** What somebody does to an option, and who hears why not. */
export type OptionAct = {
  /** What it is called in a message. */
  name: string;
  what: "added" | "edited" | "moved" | "removed";
  /** What the option is called that its records get. */
  to?: string | undefined;
  /** They say nothing there then. */
  isEmpty?: boolean;
  refused: (why: OptionRefused) => boolean;
};

/** How several records are changed together. */
export type Setting = {
  /** The message names the only one of them. */
  isNamed?: boolean;
  /** They say so now, or did already. */
  saved?: () => void;
  /** Hears why none of them was changed, and says whether somebody reads that where they are. */
  refused?: (why: Problem) => boolean;
  /** What the list is asked for, if they ticked all of it. */
  filter?: Filter | undefined;
};
/** Which records a list has, for a change of all of them. */
export type Filter = Pick<Query, "where" | "any" | "search" | "shown">;
/** The filter of a list. Nothing where it is asked for in a way that a change cannot be. */
export const filterOf = ({
  where,
  any,
  search,
  shown,
  named,
  by,
  trash,
  board,
}: Query): Filter | undefined =>
  named || by || trash || board
    ? undefined
    : {
        ...(where && { where }),
        ...(any && { any }),
        ...(search && { search, shown: shown ?? [] }),
      };

/** What somebody was shown before they erased a record, and who hears what came of it. */
export type Erasing = {
  /** The name that they typed. */
  called?: string;
  /** Stands for what goes with it, see `Mentions`. If that is something else by now, it stays. */
  saw?: string | undefined;
  /** It is erased, and the page still has it. */
  erased?: () => void;
  /** Says whether somebody reads that where they are. */
  refused?: (why: Problem) => boolean;
};
