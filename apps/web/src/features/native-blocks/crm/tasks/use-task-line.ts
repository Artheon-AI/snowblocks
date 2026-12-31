import { useEffect, useState } from "react";

import { readTask, textOfTask } from "@/features/native-blocks/crm/entries";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { useCell } from "@/sync/records/use-records";
import { readChange, writeLine, type Said } from "./line";

/**
 * The line of a task while somebody changes it. Until they type it says what a colleague makes of
 * the task meanwhile.
 */
export function useTaskLine(id: string) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  /** Its words are those of the day on which it opened, also after midnight. */
  const [now] = useState(today);
  const at = { kind: "task", id, column: "line" };
  const said = readTask(useCell(records, at).text);
  const [typed, setTyped] = useState<{ text: string; was: Said }>();
  // A line that goes while somebody types in it is left as well.
  useEffect(() => () => records.leave({ kind: "task", id, column: "line" }), [records, id]);
  const was = typed?.was ?? said;
  const text = typed?.text ?? writeLine(said, now);
  return {
    text,
    /** The day that it names now. */
    day: readChange(text, was, now).day,
    type: (text: string) => {
      if (text === writeLine(was, now)) {
        records.cancel(at);
        return setTyped(undefined);
      }
      setTyped({ text, was });
      records.type(at, textOfTask(readChange(text, was, now)));
    },
    save: () => records.leave(at),
    drop: () => records.cancel(at),
  };
}
