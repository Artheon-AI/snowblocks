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
  /**
   * The version on which the oldest words that wait were written. A later one would tell the server
   * that they were written after everybody was erased who was in it by then.
   */
  since?: number | undefined;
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
  /** Somebody in it was erased while it waited, so its person looks through it before it goes. */
  isLook?: boolean | undefined;
  /** It is in a window and no record yet. Nothing of it is sent before they add it. */
  isDraft?: boolean | undefined;
};
/**
 * Where that is, so that it is there again after a reload or a new start of the browser. Each window
 * has its own, and takes over those of a window that is gone.
 */
export type KeptWritings = {
  /**
   * "here" if the browser has no room, so it goes with this page. "lost" if it is not theirs any more,
   * because they signed out in another window or another one took it over.
   */
  set: (writing: KeptWriting) => "kept" | "here" | "lost";
  delete: (id: string) => void;
  /** Hear of them until the returned function is called. */
  watch: (hears: {
    /**
     * Go on with this one. Call `moved` before keeping it. False if that cannot be now, and then it
     * is offered again.
     */
    take: (writing: KeptWriting, moved: () => void) => boolean;
    /** Give this one up, or all of them. */
    lost: (id?: string) => void;
  }) => () => void;
  /** One that no window has open, which this one has from now on. */
  takeDraft: (kind: string) => KeptWriting | undefined;
  /** Its window is closed, and the next one that opens can have it. */
  restDraft: (id: string) => void;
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
  /**
   * It is saved as this version, which is not read yet. Without conflicts it was saved, and nobody
   * can say any more which there were.
   */
  answer?: { version: number; conflicts?: Conflicts } | undefined;
  /** It was there before this page, which has not seen yet what the server has of it. */
  isBack?: boolean | undefined;
  /** It is a new one that waited. Whom it names can be erased since, so they are read before it goes. */
  isStale?: boolean | undefined;
  /** These are read for that now. */
  checks?: string[] | undefined;
  /** The server refused one of them, so they were read once more. */
  isChecked?: boolean | undefined;
  /** The browser has no room for it. */
  isOnlyHere?: boolean | undefined;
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
  /** Somebody in it was erased, so its person looks through it. */
  isLook: boolean;
  /** It goes with this page. */
  isOnlyHere: boolean;
};
/** What it says about one that nobody writes in. */
export const nothing: Written = {
  ...{ isUnborn: false, isRead: false, isUnsaved: false, refused: {}, questions: {} },
  ...{ isRestored: false, isGone: false, isLook: false, isOnlyHere: false },
};
