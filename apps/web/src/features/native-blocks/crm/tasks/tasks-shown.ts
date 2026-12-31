import { useMemo, useRef, useState, type RefObject } from "react";

import type { Whose } from "./tasks-of";
import type { Walk } from "./walk";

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
  /** Those that were ticked, and what they do with them that nobody has answered yet. */
  sent: RefObject<{ act: string; ids: string[] } | undefined>;
  /** They go through these one after another. Nothing while they look at all of them. */
  walk: Walk | undefined;
  setWalk: (next: Walk | undefined | ((walk: Walk) => Walk)) => void;
};
export function useTasksShown(isOpen: boolean): TasksShown {
  const [whose, choose] = useState<Whose>("mine");
  const [hasDone, showDone] = useState(false);
  const [walk, setWalk] = useState<Walk>();
  const ticked = useRef<string[]>([]);
  const sent = useRef<TasksShown["sent"]["current"]>(undefined);
  return useMemo(
    () => ({
      ...{ isOpen, whose, choose, hasDone, showDone, ticked, sent, walk },
      setWalk: (next) => setWalk((now) => (typeof next === "function" ? now && next(now) : next)),
    }),
    [isOpen, whose, hasDone, walk],
  );
}
