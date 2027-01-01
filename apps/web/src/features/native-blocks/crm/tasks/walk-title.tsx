import { useEffect, useRef, useState } from "react";

import { readTask, textOfTask } from "@/features/native-blocks/crm/entries";
import { useSource } from "@/features/records/source";
import { putDown } from "@/lib/focus";
import { isComposing } from "@/lib/keys";
import { useCell } from "@/sync/records/use-records";

const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

/**
 * The title of the task that somebody is at, as a field. Enter and leaving it save it, Esc and an
 * empty one leave it as it was. A day in it stays in the words, because the day has a button of its
 * own below.
 */
export function WalkTitle({ id }: { id: string }) {
  const { records } = useSource();
  const at = { kind: "task", id, column: "line" };
  const said = readTask(useCell(records, at).text);
  const [typed, setTyped] = useState<{ text: string; was: typeof said }>();
  const isCancelled = useRef(false);
  // Whoever goes on while they type leaves it as well.
  useEffect(() => () => records.leave({ kind: "task", id, column: "line" }), [records, id]);
  function type(text: string) {
    const was = typed?.was ?? said;
    const title = oneLine(text);
    setTyped({ text: text.replace(/\n/g, " "), was });
    if (!title || title === was.title) records.cancel(at);
    else records.type(at, textOfTask({ title, day: was.day }));
  }
  return (
    <textarea
      rows={1}
      aria-label="Task"
      autoComplete="off"
      enterKeyHint="done"
      value={typed?.text ?? said.title}
      onChange={(event) => type(event.target.value)}
      onBlur={() => {
        if (isCancelled.current) records.cancel(at);
        else if (typed) records.leave(at);
        isCancelled.current = false;
        setTyped(undefined);
      }}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return;
        event.stopPropagation();
        if (event.key !== "Enter" && event.key !== "Escape") return;
        event.preventDefault();
        isCancelled.current = event.key === "Escape";
        // They go on with the task, and its keys work again.
        putDown(event.currentTarget);
      }}
      className="-mx-1.5 field-sizing-content resize-none rounded-md bg-transparent px-1.5 type-title text-lg outline-none hover:bg-(--wash-hover) focus:bg-popover focus:outline-2 focus:outline-ring focus:outline-solid max-sm:max-h-[4lh]"
    />
  );
}
