import { use, useSyncExternalStore } from "react";

import { later } from "@/components/later";
import { Line, SaysDay } from "@/features/records/entry";
import type { LineProps } from "@/features/records/on-timeline";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { useWords } from "./use-words";

const Note = later<{ id: string; on: string; gone: () => void }>("note", async () => {
  return (await import("./note")).Note;
});
const LeftNote = later<{ id: string }>("note", async () => {
  return (await import("./not-saved")).LeftNote;
});

/** A note on the timeline of a record: who wrote it and its first words. It opens into the whole. */
export function NoteEntry({ entry, on, isOpen, setOpen }: LineProps) {
  const { id } = entry;
  const { isRead, title, gist, isUnsaved } = useWords(id);
  const isBrief = use(SaysDay);
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
      <Line entry={entry} state={isUnsaved && !isOpen ? "Not saved yet" : undefined}>
        wrote a note
      </Line>
      <button
        type="button"
        aria-expanded={isOpen}
        onPointerEnter={() => void Note.ready().catch(() => {})}
        onClick={() => setOpen(!isOpen)}
        className="-mx-2 flex min-w-0 flex-col rounded-md px-2 py-1 text-left hover:bg-(--wash-hover)"
      >
        <span className={cn("max-w-full wrap-anywhere text-foreground", !isBrief && "font-medium")}>
          {isRead ? title : "Loading…"}
        </span>
        {!isOpen && !isBrief && isRead && (
          <span className="line-clamp-2 max-w-full text-pretty wrap-anywhere text-text-2">
            {gist}
          </span>
        )}
      </button>
      {isOpen && (
        <div className="@container pt-(--space-1-5) pb-(--space-2)">
          <Note {...{ id, on }} gone={() => setOpen(false)} />
        </div>
      )}
    </div>
  );
}

/** What this person wrote on this page in notes that are in the trash by now or erased. */
export function LeftNotes({ on }: { on: string }) {
  const { writing } = useSource().records;
  const left = useSyncExternalStore(writing.watchLeft, () => writing.leftOn(on));
  if (!left) return null;
  return (
    <div className="flex flex-col gap-(--space-3) pb-(--space-4)">
      {left.split(" ").map((id) => (
        <LeftNote key={id} id={id} />
      ))}
    </div>
  );
}
