import { useRef } from "react";

import { isComposing } from "@/lib/keys";
import { useTaskLine } from "./use-task-line";

/**
 * The line of a task as a field: "Send proposal, Friday". Enter and leaving it save what differs,
 * and Esc leaves the task as it was.
 */
export function EditTask({ id, done }: { id: string; done: (isByKey: boolean) => void }) {
  const line = useTaskLine(id);
  const isOver = useRef(false);
  function leave(isSaved: boolean, isByKey = false) {
    if (isOver.current) return;
    isOver.current = true;
    if (isSaved) line.save();
    else line.drop();
    done(isByKey);
  }
  return (
    <input
      autoFocus
      aria-label="Task"
      autoComplete="off"
      enterKeyHint="done"
      value={line.text}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => line.type(event.target.value)}
      onBlur={() => leave(true)}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return;
        event.stopPropagation();
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        leave(event.key === "Enter", true);
      }}
      className="h-(--ctl-sm) min-w-0 flex-1 rounded-md bg-popover px-1.5 outline-2 outline-ring outline-solid max-sm:h-9 max-sm:text-base"
    />
  );
}
