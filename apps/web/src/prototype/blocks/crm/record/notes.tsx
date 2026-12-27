// PROTOTYPE ONLY. The notes of a record, one under another, each read and written where it stands.
import { ChevronRight, Plus } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { openRecord, parseAt } from "../../../nav";
import { store } from "../../../state";
import { setTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import { whenLabel } from "../dates";
import { around, openDeals } from "../derive";
import { Actor, whoName } from "../marks";
import { addNote, crm, recordIn, type Data, type Meeting, type Note, type Rec } from "../model";
import { NotePaper } from "../note-paper";
import { gistOf } from "../values";
import { isContact } from "./who";

/** The note that was just started, which opens with the title ready for typing. */
let fresh: string | null = null;
export const isFresh = (id: string): boolean => id === fresh;

/** Beside a list, a note says which list it was written from. */
export function fromList(): { list?: string } {
  const place = parseAt(store.get().at);
  const list = place.kind === "block" ? /^list-(.+)$/.exec(place.section ?? "")?.[1] : undefined;
  return list ? { list } : {};
}
/** A new note belongs to the record, and to the company of a deal or a contact. */
export function startNote(rec: Rec): string {
  const company = typeof rec.values.company === "string" ? [rec.values.company] : [];
  fresh = addNote({ title: "", body: "", about: [rec.ref, ...company], ...fromList() });
  return fresh;
}
/** Notes for a meeting, about everybody and everything the meeting was about. */
export function noteFor(rec: Rec, meeting: Meeting): string {
  const there = Object.values(crm().notes).find((note) => note.meeting === meeting.id);
  if (there) return (fresh = there.id);
  const about = [...new Set([rec.ref, ...(meeting.about ?? [])])];
  fresh = addNote({ title: meeting.title, body: "", about, meeting: meeting.id });
  return fresh;
}

/** From the day: the notes stand on the deal the meeting is about, or on whoever comes. */
export function takeNotes(data: Data, meeting: Meeting): void {
  const guest = recordIn(data, meeting.with.find(isContact));
  const company = recordIn(data, String(guest?.values.company ?? ""));
  const [deal] = [company, guest].flatMap((one) => (one ? openDeals(data, one.ref) : []));
  const rec = deal ?? company ?? guest;
  if (!rec) return;
  noteFor(rec, meeting);
  setTweak("crmTab", "notes");
  openRecord(rec.ref);
}

/** One line of a note, which opens into the whole of it. */
export function NoteItem({ note, open: start = false }: { note: Note; open?: boolean }) {
  const started = isFresh(note.id);
  const [open, setOpen] = useState(start || started);
  if (open)
    return (
      <div className="flex min-w-0 gap-1.5 py-(--space-3)">
        <button
          type="button"
          aria-label="Close the note"
          aria-expanded
          onClick={() => setOpen(false)}
          className="mt-px grid size-5 shrink-0 place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRight className="size-3.5 rotate-90" />
        </button>
        <div className="min-w-0 flex-1">
          <NotePaper note={note} autoFocus={started} />
        </div>
      </div>
    );
  return (
    <button
      type="button"
      aria-expanded={false}
      onClick={() => setOpen(true)}
      className="-mx-2 flex w-[calc(100%+1rem)] min-w-0 items-start gap-1.5 rounded-md px-2 py-(--space-2-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="grid size-5 shrink-0 place-items-center text-icon">
        <ChevronRight className="size-3.5" aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{note.title || "Untitled"}</span>
          <span className="shrink-0 text-xs text-text-3">{whenLabel(note.created)}</span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-text-2">
          <Actor who={note.by} />
          <span className="truncate">
            {whoName(note.by).split(" ")[0]}: {gistOf(note.body) || "Empty"}
          </span>
        </span>
      </span>
    </button>
  );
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
        <Button data-changes variant="outline" size="sm" onClick={() => startNote(rec)}>
          <Plus data-icon="inline-start" />
          New note
        </Button>
      </div>
      <div className={cn("divide-y divide-hair", notes.length > 0 && "border-t border-hair")}>
        {notes.map((note, index) => (
          <NoteItem key={note.id} note={note} open={index === 0} />
        ))}
      </div>
    </div>
  );
}
