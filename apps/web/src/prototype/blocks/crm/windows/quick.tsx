// PROTOTYPE ONLY. A task or a note from anywhere, about a record or about nothing yet.
import { X } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { closeOverlay, go, openRecord } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { About } from "../about-picker";
import type { Ask } from "../actions";
import { fullDate } from "../dates";
import { FormField } from "../form";
import { addNote, addTask, MY_ID, useCrm, type Field, type Ref, type Value } from "../model";
import { RichEditor } from "../rich-editor";
import { namedIn, readLine } from "../when";

const OWNER: Field = { id: "owner", name: "Owner", type: "user" };

/** From a record or a list, the window is about what was open there. */
const startOf = (ask: Ask): Ref[] => ask.refs ?? [];

export function NewTaskWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [text, setText] = useState("");
  const [owner, setOwner] = useState<Value>(MY_ID);
  const [missing, setMissing] = useState(false);
  // What the line names counts until somebody chooses for themselves.
  const [chosen, setChosen] = useState<Ref[] | null>(ask.refs?.length ? startOf(ask) : null);
  const about = chosen ?? namedIn(data, text).slice(0, 1);
  const { title, due } = readLine(text);
  return (
    <FormWindow
      title="New task"
      submit="Add task"
      close={closeOverlay}
      onSubmit={() => {
        if (!title) return setMissing(true);
        addTask({ title, due, about, ...(typeof owner === "string" ? { owner } : {}) });
        closeOverlay();
        const [first] = about;
        toast("Task added", {
          id: "task",
          action: {
            label: "Open",
            onClick: () => (first ? openRecord(first) : go("b/crm/tasks")),
          },
        });
      }}
    >
      <TextField
        label="Task"
        value={text}
        onChange={(next) => {
          setText(next);
          setMissing(false);
        }}
        autoFocus
        placeholder="Send proposal to Halden, Friday"
        hint={due ? `Due ${fullDate(due)}` : "Add a day after a comma"}
        error={missing && "Type the task."}
      />
      <Labelled label="About">
        <About value={about} onChange={setChosen} />
      </Labelled>
      <FormField kind="deal" field={OWNER} value={owner} onChange={setOwner} />
    </FormWindow>
  );
}

function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="group" aria-label={label} className="flex min-w-0 flex-col gap-(--space-1-5)">
      <span className="font-medium">{label}</span>
      {children}
    </div>
  );
}

export function NewNoteWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [missing, setMissing] = useState(false);
  const [about, setAbout] = useState(startOf(ask));
  // A note that starts on a list says from which one it is.
  const [list, setList] = useState(ask.list ? data.lists[ask.list] : undefined);
  const save = () => {
    if (!title.trim() && !body.trim()) return setMissing(true);
    addNote({ title: title.trim(), body, about, ...(list ? { list: list.id } : {}) });
    closeOverlay();
    const [first] = about;
    toast("Note added", {
      id: "note",
      action: {
        label: "Open",
        onClick: () => (first ? openRecord(first) : go("b/crm/notes")),
      },
    });
  };
  return (
    <FormWindow title="New note" submit="Add note" close={closeOverlay} onSubmit={save}>
      <TextField
        label="Title"
        value={title}
        autoFocus
        onChange={(next) => {
          setTitle(next);
          setMissing(false);
        }}
        error={missing && "Write something first."}
      />
      <RichEditor
        value=""
        onChange={(next) => {
          setBody(next);
          setMissing(false);
        }}
        onSubmit={save}
        label="Note"
        placeholder="Write what was said. Type @ to mention somebody."
        className="min-h-32"
      >
        {(tools, editor) => (
          <div className="surface-field flex min-w-0 flex-col rounded-lg focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-ring focus-within:outline-solid">
            <div className="flex border-b border-hair p-1">{tools}</div>
            <div className="max-h-[40vh] overflow-y-auto px-3 py-2">{editor}</div>
          </div>
        )}
      </RichEditor>
      <Labelled label="About">
        <About value={about} onChange={setAbout} />
      </Labelled>
      {list && (
        <p className="flex items-center gap-1 text-text-2">
          From the list {list.name}
          <button
            type="button"
            aria-label={`Not from ${list.name}`}
            onClick={() => setList(undefined)}
            className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3" />
          </button>
        </p>
      )}
    </FormWindow>
  );
}
