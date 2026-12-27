// PROTOTYPE ONLY. A list: its name, what it holds, and the stages of its own.
import { GripVertical, Plus, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { closeOverlay, go } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import type { Ask } from "../actions";
import { Dot } from "../marks";
import {
  addToList,
  createList,
  newId,
  setList,
  useCrm,
  type Kind,
  type Stage,
  type Tone,
} from "../model";
import { FormField } from "../form";

const TONES: Tone[] = ["slate", "blue", "violet", "amber", "teal", "green", "red"];
const START: Stage[] = [
  { id: "todo", name: "To do", tone: "slate" },
  { id: "doing", name: "In progress", tone: "amber" },
  { id: "done", name: "Done", tone: "green" },
];

export function ListWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const there = ask.list ? data.lists[ask.list] : undefined;
  const [name, setName] = useState(there?.name ?? ask.name ?? "");
  const [of, setOf] = useState<Kind>(there?.of ?? ask.kind ?? "company");
  const [stages, setStages] = useState<Stage[]>(there?.stages ?? START);
  const [missing, setMissing] = useState(false);
  const used = (id: string) => there?.entries.filter((entry) => entry.stage === id).length ?? 0;
  const move = (index: number, by: number) => {
    const next = [...stages];
    const [one] = next.splice(index, 1);
    if (one && index + by >= 0 && index + by < stages.length) {
      next.splice(index + by, 0, one);
      setStages(next);
    }
  };
  return (
    <FormWindow
      title={there ? "Change the list" : "New list"}
      submit={there ? "Save" : "Add list"}
      close={closeOverlay}
      onSubmit={() => {
        const title = name.trim();
        if (!title) return setMissing(true);
        const kept = stages.filter((stage) => stage.name.trim());
        closeOverlay();
        if (there) {
          setList(there.id, { name: title, stages: kept });
          return;
        }
        const id = createList(title, of, kept);
        if (ask.refs?.length) addToList(id, ask.refs);
        go(`b/crm/list-${id}`);
        toast(`${title} is ready`, { id: "list" });
      }}
    >
      <TextField
        label="Name"
        value={name}
        onChange={(next) => {
          setName(next);
          setMissing(false);
        }}
        autoFocus
        error={missing && "Give it a name."}
      />
      {!there && !ask.refs?.length && (
        <FormField
          kind="deal"
          field={{
            id: "of",
            name: "Holds",
            type: "status",
            options: [
              { id: "company", name: "Companies" },
              { id: "person", name: "Contacts" },
              { id: "deal", name: "Deals" },
            ],
          }}
          value={of}
          onChange={(value) => setOf(value as Kind)}
        />
      )}
      <fieldset className="flex flex-col gap-1">
        <legend className="mb-(--space-1-5) font-medium">Stages</legend>
        {stages.map((stage, index) => (
          <div key={stage.id} className="flex items-center gap-1.5">
            <button
              type="button"
              aria-label={`Move ${stage.name}, with the arrow keys`}
              title="Move with the arrow keys"
              onKeyDown={(event) => {
                const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                if (!by) return;
                event.preventDefault();
                move(index, by);
              }}
              className="grid h-(--ctl) w-5 shrink-0 place-items-center rounded-md text-icon outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <GripVertical className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label="Another colour"
              title="Another colour"
              onClick={() =>
                setStages(
                  stages.map((one) =>
                    one.id === stage.id
                      ? {
                          ...one,
                          tone:
                            TONES[(TONES.indexOf(one.tone ?? "slate") + 1) % TONES.length] ??
                            "slate",
                        }
                      : one,
                  ),
                )
              }
              className="grid size-6 shrink-0 place-items-center rounded-md outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Dot tone={stage.tone} />
            </button>
            <Input
              aria-label={`Stage ${String(index + 1)}`}
              value={stage.name}
              onChange={(event) =>
                setStages(
                  stages.map((one) =>
                    one.id === stage.id ? { ...one, name: event.target.value } : one,
                  ),
                )
              }
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove ${stage.name}`}
              title={used(stage.id) ? `${String(used(stage.id))} in this stage` : undefined}
              disabled={stages.length < 2 || used(stage.id) > 0}
              onClick={() => setStages(stages.filter((one) => one.id !== stage.id))}
            >
              <X />
            </Button>
          </div>
        ))}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="self-start text-text-2"
          onClick={() =>
            setStages([
              ...stages,
              {
                id: newId("stage"),
                name: "",
                tone: TONES[stages.length % TONES.length] ?? "slate",
              },
            ])
          }
        >
          <Plus data-icon="inline-start" />
          Add a stage
        </Button>
      </fieldset>
    </FormWindow>
  );
}
