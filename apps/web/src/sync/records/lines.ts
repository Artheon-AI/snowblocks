import { createTold } from "./told";
import type { Adding } from "./types";

/** One that somebody typed, until it is saved. */
export type Sent = {
  operation: string;
  called: string;
  one: Adding;
  /** The line that it is from, if that is not the only one for its kind. */
  from?: string;
  /**
   * What it needs is still being looked for. It gives the record as it is to be saved, or nothing
   * where nobody could say.
   */
  ready?: (() => Promise<Adding | undefined>) | undefined;
  /** The line as they typed it, to change it and send it again. */
  text: string;
  /** The same for a form with several fields, whose block knows what is in here. */
  form?: unknown;
  /** What the page says once it is there. Without it the table shows it. */
  says?: string;
  /** Why it is not there. Missing while it is on its way. */
  problem?: string | undefined;
  /** Who has the address already. */
  has?: { kind: string; id: string } | undefined;
  /** Nobody answered, so it can be saved. */
  isUnknown?: boolean;
};
/** `form` is what they chose beside the text. */
export type Line = { text: string; form?: unknown; sent: Sent[] };
export const emptyLine: Line = { text: "", sent: [] };

/**
 * What somebody typed in the line or the form for a new one of each kind, and what was not added from there. It is with
 * the records, so it is there again after another page or another workspace.
 */
export function createLines(
  /** So many of them are not known to be saved. */
  counted: () => void,
) {
  const told = createTold();
  let all: Partial<Record<string, Line>> = {};
  let unsaved = 0;
  return {
    all: () => all,
    watch: (changed: () => void) => told.watch("lines", changed),
    unsaved: () => unsaved,
    change(name: string, next: (line: Line) => Partial<Line>) {
      const line = all[name] ?? emptyLine;
      all = { ...all, [name]: { ...line, ...next(line) } };
      const now = Object.values(all).reduce(
        (sum, one) => sum + one!.sent.length + (one!.text.trim() ? 1 : 0),
        0,
      );
      const isOther = now !== unsaved;
      unsaved = now;
      told.tell("lines");
      if (isOther) counted();
    },
  };
}
