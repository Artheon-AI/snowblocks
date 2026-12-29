import type { FocusEvent, RefObject } from "react";

import type { At } from "@/sync/records/edits";

/** Where the keyboard goes once a value was left. "away" if it is gone already. */
export type Leaving = "away" | "here" | "down" | "right" | "left";

/** What every editor is given. */
export type EditorProps = {
  at: At;
  /** What it is called for whoever hears it. */
  label: string;
  /**
   * In a cell of a table Enter goes down and Tab goes on, as in a spreadsheet. A title and a text
   * about a record are written over several lines, and Enter is the end of them.
   */
  place: "cell" | "page" | "title" | "about";
  /** An example, for whoever begins with nothing. */
  hint?: string | undefined;
  /** The letters with which somebody opened a list. They begin its search. */
  typed?: string | undefined;
  /** What was typed is with the engine already, whichever way they leave. */
  leave: (to: Leaving) => void;
  /** The control that has the keyboard, for whoever wants to give it back. */
  controlRef?: RefObject<HTMLElement | null>;
};

/** What a popup of an editor has, so that going there is not leaving the editor. */
export const partOfEditor = { "data-editor": "" };
/** Whether the keyboard left `event.currentTarget` and everything that belongs to it. */
export function isLeft({ currentTarget, relatedTarget }: FocusEvent) {
  const to = relatedTarget as Element | null;
  // Another window of the computer takes the keyboard for a while, and nobody left the value.
  return !currentTarget.contains(to) && !to?.closest("[data-editor]") && document.hasFocus();
}
