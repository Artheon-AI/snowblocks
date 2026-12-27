// PROTOTYPE ONLY. A task or a note from anywhere, about a record or about nothing yet.
import { useState } from "react";
import { toast } from "sonner";

import { closeOverlay, go } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { Textarea } from "../../../ui/textarea";
import { addLine, type Ask } from "../actions";
import { dayLabel } from "../dates";
import { FormField } from "../form";
import { addNote, MY_ID, type Field, type Value } from "../model";
import { readLine } from "../when";

const ABOUT: Field = { id: "company", name: "Company", type: "record", to: "company" };
const DEAL: Field = { id: "deal", name: "Deal", type: "record", to: "deal" };
const OWNER: Field = { id: "owner", name: "Owner", type: "user" };

function useAbout(ask: Ask) {
  const [company, setCompany] = useState<Value>(
    ask.refs?.find((ref) => ref.startsWith("company:")),
  );
  const [deal, setDeal] = useState<Value>(ask.refs?.find((ref) => ref.startsWith("deal:")));
  const refs = [deal, company].filter(
    (ref): ref is string => typeof ref === "string" && ref !== "",
  );
  const fields = (
    <div className="flex gap-(--space-3)">
      <FormField kind="deal" field={ABOUT} value={company} onChange={setCompany} />
      <FormField kind="deal" field={DEAL} value={deal} onChange={setDeal} />
    </div>
  );
  return { refs, fields };
}

export function NewTaskWindow({ ask }: { ask: Ask }) {
  const [text, setText] = useState("");
  const [owner, setOwner] = useState<Value>(MY_ID);
  const [missing, setMissing] = useState(false);
  const { refs, fields } = useAbout(ask);
  const { due } = readLine(text);
  return (
    <FormWindow
      title="New task"
      submit="Add task"
      close={closeOverlay}
      onSubmit={() => {
        if (!addLine(text, refs, typeof owner === "string" ? owner : undefined))
          return setMissing(true);
        closeOverlay();
        toast("Task added", {
          id: "task",
          action: { label: "Open tasks", onClick: () => go("b/crm/tasks") },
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
        placeholder="Send proposal, Friday"
        hint={due ? `Due ${dayLabel(due)}` : "Add a day after a comma"}
        error={missing && "Say what is to do."}
      />
      {fields}
      <FormField kind="deal" field={OWNER} value={owner} onChange={setOwner} />
    </FormWindow>
  );
}

export function NewNoteWindow({ ask }: { ask: Ask }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [missing, setMissing] = useState(false);
  const { refs, fields } = useAbout(ask);
  return (
    <FormWindow
      title="New note"
      submit="Add note"
      close={closeOverlay}
      onSubmit={() => {
        if (!title.trim() && !body.trim()) return setMissing(true);
        addNote({ title: title.trim(), body: body.trim(), about: refs });
        closeOverlay();
        toast("Note added", {
          id: "note",
          action: { label: "Open notes", onClick: () => go("b/crm/notes") },
        });
      }}
    >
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
      <Textarea
        aria-label="Note"
        placeholder="Write what was said"
        className="min-h-32"
        value={body}
        onChange={(event) => setBody(event.target.value)}
      />
      {fields}
    </FormWindow>
  );
}
