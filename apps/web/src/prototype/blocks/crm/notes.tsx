// PROTOTYPE ONLY. The page Notes: every note, with the open one beside the list.
import { ArrowLeft, NotebookPen, Plus } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../../nav";
import { Button } from "../../ui/button";
import { periodOf, whenLabel } from "./dates";
import { Nothing } from "./empty";
import { RecordMark } from "./marks";
import { addNote, recordIn, useCrm } from "./model";
import { NotePaper } from "./note-paper";

export function Notes() {
  const data = useCrm();
  const phone = useDevice() === "phone";
  const notes = Object.values(data.notes).sort((a, b) => b.created.localeCompare(a.created));
  const [open, setOpen] = useState<string | null>(phone ? null : (notes[0]?.id ?? null));
  const note = open ? data.notes[open] : undefined;
  const add = () => setOpen(addNote({ title: "", body: "", about: [] }));
  if (notes.length === 0)
    return (
      <Nothing
        icon={<NotebookPen />}
        title="Write the first note"
        text="Notes belong to a company, a contact or a deal, and stand here together."
      >
        <Button onClick={add}>
          <Plus data-icon="inline-start" />
          New note
        </Button>
      </Nothing>
    );
  return (
    <div className="flex min-h-0 flex-1">
      {!(phone && note) && (
        <div className="flex w-80 shrink-0 flex-col border-r border-hair max-sm:w-full max-sm:border-r-0">
          <div className="flex min-h-[calc(var(--line-h)+4px)] shrink-0 items-center justify-between border-b border-hair pr-2 pl-(--space-4) text-text-2">
            {notes.length} notes
            <Button size="sm" variant="ghost" onClick={add}>
              <Plus data-icon="inline-start" />
              New note
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-(--space-2)">
            {notes.map((entry, index) => {
              const about = recordIn(data, entry.about[0]);
              const now = periodOf(entry.created);
              const before = notes[index - 1];
              const head = !before || periodOf(before.created) !== now;
              return (
                <div key={entry.id}>
                  {head && (
                    <h2 className="px-2 pt-(--space-3) pb-1 text-xs font-medium text-faint">
                      {now}
                    </h2>
                  )}
                  <button
                    type="button"
                    aria-current={entry.id === open ? "true" : undefined}
                    onClick={() => setOpen(entry.id)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-lg px-2 py-(--space-2) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                      entry.id === open && "bg-(--wash-on) hover:bg-(--wash-on)",
                    )}
                  >
                    <span className="flex items-baseline gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {entry.title || "Untitled"}
                      </span>
                      <span className="shrink-0 text-xs text-text-3 tabular-nums">
                        {whenLabel(entry.created)}
                      </span>
                    </span>
                    <span className="truncate text-text-2">{entry.body || "Empty"}</span>
                    {about && (
                      <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-text-2">
                        <RecordMark rec={about} size="xs" />
                        <span className="truncate">{about.name}</span>
                      </span>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {note && (
        <div className="min-w-0 flex-1 overflow-y-auto px-(--space-6) py-(--space-5) max-sm:px-4">
          {phone && (
            <Button variant="ghost" className="mb-2 -ml-3" onClick={() => setOpen(null)}>
              <ArrowLeft data-icon="inline-start" />
              All notes
            </Button>
          )}
          <NotePaper note={note} onGone={() => setOpen(null)} />
        </div>
      )}
      {!note && !phone && <p className="m-auto text-text-2">Choose a note to read it.</p>}
    </div>
  );
}
