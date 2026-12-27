// PROTOTYPE ONLY. The notes of a record, one under another, each written where it stands.
import { Plus } from "lucide-react";

import { Button } from "../../../ui/button";
import { around } from "../derive";
import { addNote, type Data, type Rec } from "../model";
import { NotePaper } from "../note-paper";

/** A new note belongs to the record, and to the company of a deal or a contact. */
export function startNote(rec: Rec): string {
  const company = typeof rec.values.company === "string" ? [rec.values.company] : [];
  const id = addNote({ title: "", body: "", about: [rec.ref, ...company] });
  requestAnimationFrame(() => {
    requestAnimationFrame(() =>
      document.querySelector<HTMLElement>(`[data-note="${id}"] input`)?.focus(),
    );
  });
  return id;
}

export function RecordNotes({ data, rec }: { data: Data; rec: Rec }) {
  const { notes } = around(data, rec.ref);
  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between pb-(--space-2)">
        <span className="text-text-2">
          {notes.length === 0
            ? "No notes yet"
            : `${String(notes.length)} ${notes.length === 1 ? "note" : "notes"}`}
        </span>
        <Button variant="outline" size="sm" onClick={() => startNote(rec)}>
          <Plus data-icon="inline-start" />
          New note
        </Button>
      </div>
      <div className="divide-y divide-hair border-t border-hair">
        {notes.map((note) => (
          <div key={note.id} className="py-(--space-4)">
            <NotePaper note={note} links={note.about.some((ref) => ref !== rec.ref)} />
          </div>
        ))}
      </div>
    </div>
  );
}
