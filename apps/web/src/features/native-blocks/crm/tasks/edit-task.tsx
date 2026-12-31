import { useEffect, useRef, useState } from "react";

import { readTask, textOfTask } from "@/features/native-blocks/crm/entries";
import { useSource } from "@/features/records/source";
import { isComposing } from "@/lib/keys";
import { useToday } from "@/lib/today";
import { useCell } from "@/sync/records/use-records";
import { readChange, writeLine, type Said } from "./line";

/**
 * The line of a task as a field: "Send proposal, Friday". Enter and leaving it save what differs,
 * and Esc leaves the task as it was. Until somebody types, the field says what a colleague makes of
 * the task meanwhile.
 */
export function EditTask({ id, done }: { id: string; done: (isByKey: boolean) => void }) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  /** Its words are those of the day on which it opened, also after midnight. */
  const [now] = useState(today);
  const at = { kind: "task", id, column: "line" };
  const said = readTask(useCell(records, at).text);
  const [typed, setTyped] = useState<{ text: string; was: Said }>();
  const isOver = useRef(false);
  // A line that goes while somebody types in it is left as well.
  useEffect(() => () => records.leave({ kind: "task", id, column: "line" }), [records, id]);

  function type(text: string) {
    const was = typed?.was ?? said;
    if (text === writeLine(was, now)) {
      records.cancel(at);
      return setTyped(undefined);
    }
    setTyped({ text, was });
    records.type(at, textOfTask(readChange(text, was, now)));
  }
  function leave(isSaved: boolean, isByKey = false) {
    if (isOver.current) return;
    isOver.current = true;
    if (isSaved) records.leave(at);
    else records.cancel(at);
    done(isByKey);
  }
  return (
    <input
      autoFocus
      aria-label="Task"
      autoComplete="off"
      enterKeyHint="done"
      value={typed?.text ?? writeLine(said, now)}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => type(event.target.value)}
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
