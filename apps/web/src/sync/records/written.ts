import type { Own, Question, Sent } from "./together";
import type { Problem, Writes } from "./types";

/** An editor that holds a text itself. */
export type Hand = {
  text: () => string;
  /**
   * False while it cannot, because somebody is in the middle of a letter. `isOwn` is for what they
   * chose themselves, which they can take back.
   */
  take: (text: string, isOwn?: boolean) => boolean;
};
export type Sending = {
  /** Asked again after a lost answer, it is the very same request. */
  operation: string;
  fields: Record<string, Sent>;
  /** The version they wrote on. Nobody who was erased after it may come back with the text. */
  version?: number | undefined;
  /** It is the first save of a new record, which says this beside the texts. */
  adds?: Adds | undefined;
};
/** What a new record says beside its texts, such as whom it is about. */
export type Adds = Record<string, unknown>;
/** What is kept of a record that somebody writes in, until the server has all of it. */
export type KeptWriting = {
  kind: string;
  id: string;
  /** The version that `own` knows. */
  version: number;
  own: Record<string, Own>;
  sent?: Sending | undefined;
  /** Fields that were refused, as they were sent. They go again once they say something else. */
  refused?: Record<string, { want: string; problem: Problem }> | undefined;
  /** The database went back to a copy, so its person says which text counts. */
  isRestored?: boolean | undefined;
  /** Somebody erased the record. Only what this person wrote is left. */
  isGone?: boolean | undefined;
  /** Nobody has it yet. Its first letter saves it, with what it says beside the texts. */
  adds?: Adds | undefined;
  /** The record on whose page they wrote it. */
  on?: string | undefined;
};
/** Where that is, so that it is there again after a reload. */
export type KeptWritings = {
  all: () => KeptWriting[];
  set: (writing: KeptWriting) => void;
  delete: (id: string) => void;
};
/** One of them on this page. */
export type Writing = KeptWriting & {
  viewers: number;
  hands: Map<string, Hand>;
  /** This page began it, so its text is here without being read. */
  isOwn?: boolean | undefined;
  /** And no list has shown it yet. */
  isNew?: boolean | undefined;
  /** The request on its way. */
  asking?: Sending | undefined;
  /** It may have arrived before. */
  isAgain?: boolean | undefined;
  /** It is saved as this version, which is not read yet. */
  answer?: { version: number; conflicts: Conflicts } | undefined;
  /** What was saved last. The same again would change nothing. */
  last?: string | undefined;
  /** Why nothing of it can be saved now. */
  stopped?: Problem | undefined;
  /** Somebody else was first, so this version has to be read before anything is sent. */
  least: number;
  failures: number;
  isSlow?: boolean | undefined;
  /** To be saved once they rest. */
  rest?: Timer;
  retry?: Timer;
  slow?: Timer;
  takes?: Timer;
  stores?: Timer;
};
type Timer = ReturnType<typeof setTimeout> | undefined;
export type Conflicts = Extract<
  Awaited<ReturnType<Writes["write"]>>,
  { version: number }
>["conflicts"];

/** What a page says about a text that somebody writes. */
export type Written = {
  /** Nobody has the record yet, and without a letter nobody ever will. */
  isUnborn: boolean;
  isRead: boolean;
  /** The server does not have all of it, and it takes longer than usual. */
  isUnsaved: boolean;
  /** Why nothing of it can be saved. */
  problem?: Problem | undefined;
  /** By the field. */
  refused: Record<string, Problem>;
  questions: Record<string, Question[]>;
  isRestored: boolean;
  isGone: boolean;
};
/** What it says about one that nobody writes in. */
export const nothing: Written = {
  ...{ isUnborn: false, isRead: false, isUnsaved: false, refused: {}, questions: {} },
  ...{ isRestored: false, isGone: false },
};
