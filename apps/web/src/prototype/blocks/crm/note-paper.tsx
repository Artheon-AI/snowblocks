// PROTOTYPE ONLY. A note to read and to write. It saves itself when somebody leaves it.
import { CalendarDays, Trash2 } from "lucide-react";
import { useEffect, useRef } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../ui/button";
import { About } from "./about-picker";
import { told } from "./actions";
import { agoLabel, dayLabel, fullDate } from "./dates";
import { Actor, whoName } from "./marks";
import { deleteNote, dropEmptyNote, setNote, useCrm, type Note } from "./model";
import { RichEditor, type EditorHandle } from "./rich-editor";

const leaving = new Map<string, ReturnType<typeof setTimeout>>();

export function NotePaper({
  note,
  onGone,
  autoFocus = false,
  large = false,
}: {
  note: Note;
  onGone?: () => void;
  autoFocus?: boolean;
  /** On the Notes page, where the note is all there is. */
  large?: boolean;
}) {
  const data = useCrm();
  const editor = useRef<EditorHandle>(null);
  const title = useRef<HTMLTextAreaElement>(null);
  const list = note.list ? data.lists[note.list] : undefined;
  const meeting = note.meeting ? data.meetings[note.meeting] : undefined;
  useEffect(() => {
    if (!autoFocus) return;
    // Notes for a meeting have its name already.
    if (title.current?.value) editor.current?.focus();
    else title.current?.focus();
  }, [autoFocus]);
  const { id } = note;
  useEffect(() => {
    clearTimeout(leaving.get(id));
    return () => {
      // The last words are saved while it is left, so look a moment later.
      leaving.set(
        id,
        setTimeout(() => dropEmptyNote(id), 100),
      );
    };
  }, [id]);
  return (
    <article
      data-fixed
      className="group/note @container flex min-w-0 flex-col gap-(--space-2)"
      data-note={note.id}
    >
      <RichEditor
        key={note.id}
        value={note.body}
        label="Note"
        placeholder="Write what was said. Type @ to mention somebody."
        handle={editor}
        className={cn("max-w-prose", large ? "min-h-64 text-base" : "min-h-16")}
        onLeave={(body) => {
          if (body !== note.body) setNote(note.id, { body });
        }}
      >
        {(tools, text) => (
          <>
            <div className="flex items-start gap-2">
              <textarea
                ref={title}
                rows={1}
                key={`${note.id}-${note.title}`}
                defaultValue={note.title}
                placeholder="Title"
                aria-label="Title of the note"
                onKeyDown={(event) => {
                  event.stopPropagation();
                  if (event.key === "Enter") {
                    event.preventDefault();
                    editor.current?.focus();
                  }
                  if (event.key === "Escape") event.currentTarget.blur();
                }}
                onBlur={(event) => {
                  const next = event.target.value.replace(/\s+/g, " ").trim();
                  if (next !== note.title) setNote(note.id, { title: next });
                }}
                className={cn(
                  "field-sizing-content min-w-0 flex-1 resize-none bg-transparent type-title outline-none placeholder:text-faint",
                  large ? "text-xl" : "text-[0.9375rem]",
                )}
              />
              <Button
                data-changes
                variant="ghost"
                size="icon-xs"
                aria-label="Delete the note"
                title="Delete"
                className={cn(
                  !large &&
                    "opacity-0 group-focus-within/note:opacity-100 group-hover/note:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
                )}
                onClick={() => {
                  onGone?.();
                  told(`${note.title || "The note"} is deleted`, deleteNote(note.id));
                }}
              >
                <Trash2 />
              </Button>
            </div>
            <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-text-2">
              <span className="flex items-center gap-1.5" title={fullDate(note.created)}>
                <Actor who={note.by} />
                {whoName(note.by)}, {agoLabel(note.created).toLowerCase()}
              </span>
              {list && <span>From the list {list.name}</span>}
              {meeting && (
                <span className="flex min-w-0 items-center gap-1.5">
                  <CalendarDays className="size-3.5 shrink-0 text-icon" aria-hidden />
                  <span className="truncate">
                    {meeting.title}, {dayLabel(meeting.start).toLowerCase()}
                  </span>
                </span>
              )}
              <About value={note.about} onChange={(about) => setNote(note.id, { about })} />
            </div>
            {large && <div className="sticky top-0 z-10 -ml-1 bg-panel py-1">{tools}</div>}
            {text}
            {!large && (
              <div className="-ml-1 opacity-0 group-focus-within/note:opacity-100 pointer-coarse:opacity-100">
                {tools}
              </div>
            )}
          </>
        )}
      </RichEditor>
    </article>
  );
}
