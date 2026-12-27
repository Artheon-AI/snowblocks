// PROTOTYPE ONLY. A new company, contact or deal. Only the name is needed. A contact's email finds
// its company, and a record that is there already says so before there are two.
import { useMemo, useState } from "react";

import { closeOverlay, openRecord } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { addLine, type Ask } from "../actions";
import { FormField } from "../form";
import { RecordMark } from "../marks";
import {
  createRecord,
  KIND_NAME,
  MY_ID,
  recordIn,
  recordsOf,
  useCrm,
  type Kind,
  type Rec,
  type Value,
} from "../model";
import { fieldAt } from "../schema";

const FIELDS: Record<Kind, string[][]> = {
  company: [["domain"], ["status", "owner"], ["industry", "place"]],
  person: [["email"], ["company"], ["title", "phone"]],
  deal: [["company"], ["contacts"], ["value", "close"], ["stage", "owner"]],
};
const HINTS: Record<string, string> = {
  domain: "company.example",
  email: "name@company.example",
  contacts: "Nobody yet",
  company: "No company",
  value: "€0",
  close: "No date",
};

export function NewRecordWindow({ kind, ask }: { kind: Kind; ask: Ask }) {
  const data = useCrm();
  const start: Record<string, Value> = {
    owner: MY_ID,
    ...(kind === "company" ? { status: "prospect" } : {}),
    ...(kind === "deal" ? { stage: data.config.all.stages[0]?.id } : {}),
    ...ask.values,
  };
  const [name, setName] = useState(ask.name ?? "");
  const [values, setValues] = useState(start);
  const [step, setStep] = useState("");
  const [missing, setMissing] = useState(false);
  const set = (field: string, value: Value) => setValues((now) => ({ ...now, [field]: value }));

  const byDomain = useMemo(
    () => new Map(recordsOf(data, "company").map((rec) => [String(rec.values.domain ?? ""), rec])),
    [data],
  );
  const email = String(values.email ?? "")
    .trim()
    .toLowerCase();
  // The part after the @ names the company, unless somebody chose one.
  const guessed =
    kind === "person" && !values.company ? byDomain.get(email.split("@")[1] ?? "") : undefined;
  const twin = useMemo((): Rec | undefined => {
    const typed = name.trim().toLowerCase();
    const domain = String(values.domain ?? "")
      .trim()
      .toLowerCase();
    return recordsOf(data, kind).find((rec) =>
      kind === "person"
        ? email !== "" && rec.values.email === email
        : kind === "company"
          ? (typed !== "" && rec.name.toLowerCase() === typed) ||
            (domain !== "" && rec.values.domain === domain)
          : false,
    );
  }, [data, kind, name, email, values.domain]);
  const company = recordIn(data, typeof values.company === "string" ? values.company : undefined);
  const suggested = kind === "deal" && company ? `${company.name} ` : "";

  const save = () => {
    const title = name.trim();
    if (!title) return setMissing(true);
    const clean = Object.fromEntries(
      Object.entries({
        ...values,
        ...(guessed ? { company: guessed.ref } : {}),
        ...(email ? { email } : {}),
      }).filter(([, value]) => value !== "" && value !== undefined && value !== null),
    );
    const ref = createRecord({ kind, name: title, values: clean });
    if (step.trim())
      addLine(step, [ref], typeof values.owner === "string" ? values.owner : undefined);
    closeOverlay();
    openRecord(ref);
  };
  return (
    <FormWindow
      title={`New ${KIND_NAME[kind].one}`}
      submit={`Add ${KIND_NAME[kind].one}`}
      close={closeOverlay}
      onSubmit={save}
    >
      <TextField
        label="Name"
        value={name}
        onChange={(next) => {
          setName(next);
          setMissing(false);
        }}
        autoFocus
        placeholder={kind === "deal" ? `${suggested}pilot`.trim() : ""}
        error={missing && "Give it a name."}
      />
      {FIELDS[kind].map((row) => (
        <div key={row.join()} className="flex gap-(--space-3)">
          {row.map((id) => {
            const field = fieldAt(data, kind, id);
            return field ? (
              <FormField
                key={id}
                kind={kind}
                field={field}
                value={id === "company" && guessed ? guessed.ref : values[id]}
                placeholder={HINTS[id] ?? ""}
                onChange={(value) => set(id, value)}
              />
            ) : null;
          })}
        </div>
      ))}
      {kind === "deal" && (
        <TextField
          label="Next step"
          value={step}
          onChange={setStep}
          placeholder="Send proposal, Friday"
        />
      )}
      {twin && (
        <button
          type="button"
          onClick={() => {
            closeOverlay();
            openRecord(twin.ref);
          }}
          className="flex items-center gap-2 rounded-lg bg-(--wash) px-2.5 py-2 text-left outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RecordMark rec={twin} />
          <span className="min-w-0 flex-1 truncate">{twin.name} is here already</span>
          <span className="shrink-0 font-medium">Open</span>
        </button>
      )}
    </FormWindow>
  );
}
