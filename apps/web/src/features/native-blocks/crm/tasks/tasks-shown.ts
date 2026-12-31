import { useMemo, useRef, useState, type RefObject } from "react";

import type { Whose } from "./tasks-of";

/**
 * What somebody chose on the page with all tasks. It is there again when they come back, and the
 * list of pages reads it to count without asking for more.
 */
export type TasksShown = {
  /** That page is open. */
  isOpen: boolean;
  whose: Whose;
  choose: (whose: Whose) => void;
  /** Those that are done stand there too. */
  hasDone: boolean;
  showDone: (are: boolean) => void;
  /** The ones that are ticked. */
  ticked: RefObject<string[]>;
};
export function useTasksShown(isOpen: boolean): TasksShown {
  const [whose, choose] = useState<Whose>("mine");
  const [hasDone, showDone] = useState(false);
  const ticked = useRef<string[]>([]);
  return useMemo(
    () => ({ isOpen, whose, choose, hasDone, showDone, ticked }),
    [isOpen, whose, hasDone],
  );
}
