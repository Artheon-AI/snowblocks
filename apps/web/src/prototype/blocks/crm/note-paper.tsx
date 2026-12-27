// PROTOTYPE ONLY. A note to read and to write. It saves itself when somebody leaves it.
import { Trash2 } from "lucide-react";
import { useRef } from "react";

import { Button } from "../../ui/button";
import { told } from "./actions";
import { agoLabel } from "./dates";
import { Actor, RecordLink, whoName } from "./marks";
import { deleteNote, setNote, useCrm, type Note } from "./model";

export function NotePaper({
  note,
  links = true,
  onGone,
}: {
  note: Note;
  links?: boolean;
  onGone?: () => void;
}) {
  const data = useCrm();
  const body = useRef<HTMLTextAreaElement>(null);
  const list = note.list ? data.lists[note.list] : undefined;
  return (
    <article className="flex flex-col gap-(--space-3)" data-note={note.id}>
      <div className="flex items-start gap-2">
        <input
          key={`${note.id}-title`}
          defaultValue={note.title}
          placeholder="Title"
          aria-label="Title of the note"
          onKeyDown={(event) => {
            if (event.key === "Enter") body.current?.focus();
          }}
          onBlur={(event) => {
            if (event.target.value !== note.title) setNote(note.id, { title: event.target.value });
          }}
          className="type-title min-w-0 flex-1 bg-transparent text-lg outline-none placeholder:text-faint"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Delete the note"
          onClick={() => {
            onGone?.();
            told(`${note.title || "The note"} is deleted`, deleteNote(note.id));
          }}
        >
          <Trash2 />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-text-2">
        <span className="flex items-center gap-1.5">
          <Actor who={note.by} />
          {whoName(note.by)}, {agoLabel(note.created).toLowerCase()}
        </span>
        {links && note.about.map((ref) => <RecordLink key={ref} to={ref} />)}
        {list && <span>From {list.name}</span>}
      </div>
      <textarea
        ref={body}
        key={note.id}
        defaultValue={note.body}
        placeholder="Write what was said"
        aria-label="Note"
        onBlur={(event) => {
          if (event.target.value !== note.body) setNote(note.id, { body: event.target.value });
        }}
        className="field-sizing-content min-h-24 w-full max-w-prose resize-none bg-transparent text-base leading-relaxed text-(--prose) outline-none placeholder:text-faint"
      />
    </article>
  );
}
