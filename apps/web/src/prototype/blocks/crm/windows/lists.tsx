// PROTOTYPE ONLY. A new list, from nothing or from what fits a job many teams have, and the name
// and stages of one that is there.
import { ArrowLeft, X } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { closeOverlay, go } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { told, type Ask } from "../actions";
import { FieldIcon } from "../field-list";
import { TEMPLATES, type ListTemplate } from "../list-templates";
import { Dot } from "../marks";
import { addToList, createList, KIND_NAME, setList, useCrm, type Kind, type Stage } from "../model";
import { OptionsEditor } from "../options-editor";
import { Segments } from "../segments";

export function ListWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const there = ask.list ? data.lists[ask.list] : undefined;
  const refs = ask.refs ?? [];
  const [from, setFrom] = useState<ListTemplate | null>(null);
  if (there)
    return (
      <ListForm
        title="Edit list"
        submit="Save"
        name={there.name}
        stages={there.stages}
        used={(id) => there.entries.filter((entry) => entry.stage === id).length}
        onSave={(name, stages) => {
          closeOverlay();
          told(`${name} is saved`, setList(there.id, { name, stages }));
        }}
      />
    );
  if (!from) {
    // Ticked rows already say what the list holds.
    const fits = TEMPLATES.filter(
      (one) => one.id === "scratch" || refs.length === 0 || one.of === ask.kind,
    );
    return (
      <FormWindow
        title={
          refs.length > 0 && ask.kind
            ? `New list of ${String(refs.length)} ${refs.length === 1 ? KIND_NAME[ask.kind].one : KIND_NAME[ask.kind].many}`
            : "New list"
        }
        description="Records you pick for one purpose, with stages of its own."
        close={closeOverlay}
      >
        <ul className="grid gap-1.5 sm:grid-cols-2">
          {fits.map((one) => (
            <li key={one.id}>
              <button
                type="button"
                onClick={() => setFrom(one)}
                className="flex size-full flex-col gap-(--space-2) rounded-xl border border-hair-2 bg-card p-(--space-3) text-left shadow-(--sh-card) outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex items-center gap-2 font-medium">
                  <one.icon className="size-4 shrink-0 text-icon" aria-hidden />
                  <span className="truncate">{one.name}</span>
                </span>
                <span aria-hidden className="flex flex-wrap gap-x-2.5 gap-y-1 text-xs text-text-2">
                  {one.stages.slice(0, 3).map((stage) => (
                    <span key={stage.id} className="inline-flex items-center gap-1.5">
                      <Dot tone={stage.tone} />
                      {stage.name}
                    </span>
                  ))}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Button type="button" variant="outline" className="self-end" onClick={closeOverlay}>
          Cancel
        </Button>
      </FormWindow>
    );
  }
  const taken = Object.values(data.lists).map((list) => list.name);
  return (
    <ListForm
      title="New list"
      submit="Add list"
      back={() => setFrom(null)}
      name={ask.name ?? (from.id === "scratch" ? "" : unused(from.name, taken))}
      stages={from.stages}
      template={from}
      of={refs.length > 0 ? ask.kind : from.id === "scratch" ? undefined : from.of}
      start={ask.kind ?? from.of}
      taken={taken}
      onSave={(name, stages, of, fields) => {
        closeOverlay();
        const id = createList(name, of, stages, fields);
        if (refs.length > 0) addToList(id, refs);
        go(`b/crm/list-${id}`);
        toast(`${name} is ready`, { id: "list" });
      }}
    />
  );
}

/** "Investors 2" when there is one of that name. */
function unused(name: string, taken: string[]): string {
  const has = (one: string) => taken.some((other) => other.toLowerCase() === one.toLowerCase());
  let next = name;
  for (let count = 2; has(next); count += 1) next = `${name} ${String(count)}`;
  return next;
}

function ListForm({
  title,
  submit,
  back,
  name: named,
  stages: begun,
  used,
  template,
  of: fixed,
  start = "company",
  taken = [],
  onSave,
}: {
  title: string;
  submit: string;
  back?: () => void;
  name: string;
  stages: Stage[];
  used?: (id: string) => number;
  template?: ListTemplate;
  /** What it holds, when that is settled. */
  of?: Kind | undefined;
  start?: Kind;
  taken?: string[];
  onSave: (name: string, stages: Stage[], of: Kind, fields: ListTemplate["fields"]) => void;
}) {
  const [name, setName] = useState(named);
  const [stages, setStages] = useState(begun);
  const [of, setOf] = useState<Kind>(fixed ?? start);
  const [fields, setFields] = useState(template?.fields ?? []);
  const [wrong, setWrong] = useState<string | false>(false);
  return (
    <FormWindow
      title={title}
      submit={submit}
      close={closeOverlay}
      onSubmit={() => {
        const said = name.trim();
        if (!said) return setWrong("Give it a name.");
        if (taken.some((one) => one.toLowerCase() === said.toLowerCase()))
          return setWrong("A list has this name already.");
        const kept = stages.flatMap((stage) =>
          stage.name.trim() ? [{ ...stage, name: stage.name.trim() }] : [],
        );
        if (kept.length > 0) onSave(said, kept, of, fields);
      }}
    >
      {back && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={back}
          className="-mt-(--space-2) -ml-2 self-start font-normal text-text-2"
        >
          <ArrowLeft data-icon="inline-start" />
          {template?.id === "scratch" ? "Start with something" : "Start with something else"}
        </Button>
      )}
      <TextField
        label="Name"
        value={name}
        onChange={(next) => {
          setName(next);
          setWrong(false);
        }}
        autoFocus
        selects
        placeholder={template?.id === "scratch" ? "Friends of the company" : ""}
        error={wrong}
      />
      {template && !fixed && (
        <Segments
          legend="List of"
          value={of}
          onChange={setOf}
          options={[
            { id: "company", name: "Companies" },
            { id: "person", name: "Contacts" },
            { id: "deal", name: "Deals" },
          ]}
        />
      )}
      <OptionsEditor
        legend="Stages"
        add="Add a stage"
        options={stages}
        onChange={setStages}
        keepUsed
        least={1}
        {...(used ? { used } : {})}
      />
      {fields.length > 0 && (
        <fieldset>
          <legend className="mb-(--space-1-5) font-medium">Fields only this list has</legend>
          <ul className="flex flex-wrap gap-1.5">
            {fields.map((field) => (
              <li
                key={field.id}
                className="flex h-(--ctl-sm) items-center gap-1.5 rounded-lg bg-(--wash-on) pr-1 pl-2"
              >
                <FieldIcon field={field} />
                {field.name}
                <button
                  type="button"
                  aria-label={`Remove ${field.name}`}
                  onClick={() => setFields(fields.filter((one) => one !== field))}
                  className="grid h-full w-5 place-items-center rounded-md text-icon outline-none hover:text-foreground max-sm:w-9 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <X className="size-3" />
                </button>
              </li>
            ))}
          </ul>
        </fieldset>
      )}
    </FormWindow>
  );
}
