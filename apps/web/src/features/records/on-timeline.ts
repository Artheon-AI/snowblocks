import type { FC } from "react";

import type { Pointer, RecordData } from "@/sync/records/types";

export type LineProps = {
  entry: Pointer;
  /** The record on whose page it stands. */
  on: string;
  /** Somebody opened it where it stands. Then it stays until they close it. */
  isOpen: boolean;
  setOpen: (open: boolean) => void;
  /** Takes the `Look` at it, and gives the keyboard back to this afterwards. */
  look: (from: HTMLElement) => void;
};
export type LookProps = {
  id: string;
  closed: () => void;
  finalFocus: () => HTMLElement | null;
};
/**
 * What a kind brings whose records stand on the timeline of what they are about. Its mark and what
 * "What shows" calls it are those of its `KindLook`.
 */
export type OnTimeline = {
  /** Its line, beside the mark of whoever did it. */
  Line: FC<LineProps>;
  /** Whether it is one as this person sees it now, such as a task while it is done. */
  isIn?: (record: RecordData) => boolean;
  /** A look at one over the page. It stays also when its entry goes. */
  Look?: FC<LookProps>;
  /** What is left of one that somebody else took away, such as words that were not saved. */
  Left?: FC<{ on: string }>;
};
/** By the kind, in the order in which "What shows" has them. */
export type KindsOnTimeline = Record<string, OnTimeline>;
