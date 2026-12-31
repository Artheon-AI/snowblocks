import type { KeyboardEvent } from "react";

import { useSource } from "@/features/records/source";
import { hasPage } from "@/lib/kinds";
import { useKeys } from "@/features/native-blocks/crm/use-keys";
import type { TaskData } from "./tasks-of";

const steps: Record<string, number> = { j: 1, arrowdown: 1, k: -1, arrowup: -1 };

/**
 * The keys of the page with all tasks. A line has its own only while it has the keyboard itself, so
 * a button in it keeps its Enter and Space.
 */
export function useTaskKeys({
  ids,
  go,
  pick,
  finish,
  clear,
  isBeside,
}: {
  /** The lines in their order. */
  ids: string[];
  /** Give a line the keyboard. */
  go: (id: string) => void;
  pick: ((id: string, isStretch: boolean) => void) | undefined;
  /** Finishes a task that is not done yet. Missing for whoever only reads. */
  finish: ((id: string) => void) | undefined;
  /** Missing while nothing is ticked. */
  clear: (() => void) | undefined;
  /** A record is open beside the page. It goes along. */
  isBeside: boolean;
}) {
  const { records, open, beside } = useSource();
  function aboutOf(id: string) {
    const [first] = (records.get(id) as TaskData | undefined)?.about ?? [];
    return first && hasPage(first.kind) ? { kind: first.kind, id: first.id } : undefined;
  }
  const begin = () => ids[0] !== undefined && go(ids[0]);
  const start = ids.length && !isBeside ? begin : undefined;
  // Nothing on the page has the keyboard.
  useKeys({ j: start, k: start, arrowdown: start, arrowup: start, escape: clear });
  return (event: KeyboardEvent) => {
    const { target, shiftKey } = event;
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    if (!(target instanceof HTMLElement)) return;
    // What somebody types belongs to the field.
    if (target.closest("input:not([type=checkbox], [type=radio]), textarea, [contenteditable]"))
      return;
    const line = target.closest<HTMLElement>("[data-task]");
    const id = line?.dataset["task"];
    const key = event.key.toLowerCase();
    const by = steps[key];
    // Arrows go through the choices of a switch.
    if (!line && key.startsWith("arrow")) return;
    if (by) {
      const next = id === undefined ? ids[0] : ids[ids.indexOf(id) + by];
      if (next !== undefined) {
        go(next);
        const about = isBeside ? aboutOf(next) : undefined;
        if (about) beside(about.kind, about.id, { isNext: true });
      }
    } else if (key === "escape" && clear) clear();
    else if (key === "x" && id !== undefined && pick) pick(id, shiftKey);
    else if (key === "d" && id !== undefined && finish) {
      // Whoever holds it down finishes one.
      if (!event.repeat) finish(id);
    } else if (target === line && id !== undefined && (key === "enter" || key === " ")) {
      const about = aboutOf(id);
      if (about && key === "enter") {
        // Whoever comes back goes on here, also when they got to this line with a record beside it.
        line.blur();
        line.focus();
        open(about.kind, about.id);
      } else if (about) beside(about.kind, about.id, { isToggle: true });
    } else return;
    event.preventDefault();
    event.stopPropagation();
  };
}
