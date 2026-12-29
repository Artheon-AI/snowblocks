// PROTOTYPE ONLY. A new company or contact. One line is enough: a website gives a company its name,
// and an email address gives a contact both a name and a company. What is there already says so
// before there are two. A new deal has a window of its own, see deal.tsx.
import { ClipboardPaste } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { closeOverlay, openRecord } from "../../../nav";
import { FormWindow, TextField } from "../../../shared/form-window";
import { Button } from "../../../ui/button";
import { openWindow, told, type Ask } from "../actions";
import { readRecord } from "../add-line";
import { twinOf } from "../duplicates";
import { AskedFields, FormField } from "../form";
import { RecordMark } from "../marks";
import {
  createMany,
  KIND_NAME,
  MY_ID,
  recordIn,
  recordsOf,
  useCrm,
  type Kind,
  type NewRecord,
  type Rec,
  type Value,
} from "../model";
import { companyDomain, domainIn, nameOfDomain } from "../naming";
import { fieldAt } from "../schema";

const FIELDS: Record<"company" | "person", string[][]> = {
  company: [["domain"], ["status", "owner"], ["industry", "place"]],
  person: [["email"], ["company"], ["title", "phone"]],
};
const HINTS: Record<string, string> = {
  domain: "company.example",
  email: "name@company.example",
  company: "No company",
};

export function NewRecordWindow({
  kind,
  ask,
}: {
  kind: Extract<Kind, "company" | "person">;
  ask: Ask;
}) {
  const data = useCrm();
  const [line, setLine] = useState(ask.name ?? "");
  const [values, setValues] = useState<Record<string, Value>>({
    owner: MY_ID,
    ...(kind === "company" ? { status: "prospect" } : {}),
    ...ask.values,
  });
  const [missing, setMissing] = useState(false);
  const set = (field: string, value: Value) => setValues((now) => ({ ...now, [field]: value }));
  const { one, many } = KIND_NAME[kind];

  // The first line can be a website or an address. What was typed in its own field counts first.
  const email = String(values.email ?? "")
    .trim()
    .toLowerCase();
  const domain = domainIn(String(values.domain ?? ""));
  const read =
    readRecord(kind, line) ??
    (email || domain ? readRecord(kind, kind === "person" ? email : (domain ?? "")) : undefined);
  const said: Record<string, Value> = {
    ...read?.values,
    ...values,
    ...(email || domain ? (kind === "person" ? { email } : { domain }) : read?.values),
  };
  const at = kind === "person" ? companyDomain(String(said.email ?? "")) : undefined;
  const known = recordsOf(data, "company").find((rec) => at && rec.values.domain === at);
  // The part after the @ names the company, unless somebody chose one.
  const company = values.company ?? known?.ref;
  const fresh = kind === "person" && !company && at ? nameOfDomain(at) : undefined;
  const twin = read && twinOf(data, kind, read.name, { ...said, company });
  const draft: Rec | undefined = read && {
    ref: `${kind}:draft-${read.name}`,
    kind,
    name: read.name,
    values: said,
    created: "",
    by: { type: "person", name: "" },
  };

  const open = (ref: string) => {
    closeOverlay();
    openRecord(ref, { beside: true });
  };
  const save = () => {
    if (!read) return setMissing(true);
    if (twin?.sure) return open(twin.rec.ref);
    const clean = Object.fromEntries(
      Object.entries({ ...said, ...(company ? { company } : {}) }).filter(
        ([, value]) => value !== "" && value !== undefined && value !== null,
      ),
    );
    const records: NewRecord[] = [
      ...(fresh ? [{ kind: "company" as const, name: fresh, values: { domain: at } }] : []),
      { kind, name: read.name, values: { ...clean, ...(fresh ? { company: "#0" } : {}) } },
    ];
    const place = `#${String(records.length - 1)}`;
    const { refs, commit } = createMany(`Added ${read.name}`, records, {
      ...(ask.list ? { lists: { [ask.list]: [{ ref: place }] } } : {}),
    });
    const ref = refs.at(-1);
    if (ref) open(ref);
    told(`${read.name} is added`, commit, fresh ? `With the company ${fresh}` : undefined);
  };
  return (
    <FormWindow
      title={`New ${one}`}
      submit={twin?.sure ? "Open it" : twin ? "Add anyway" : `Add ${one}`}
      close={closeOverlay}
      onSubmit={save}
    >
      <TextField
        label={kind === "company" ? "Name or website" : "Name or email address"}
        value={line}
        onChange={(next) => {
          setLine(next);
          setMissing(false);
        }}
        autoFocus
        placeholder={kind === "company" ? "Fjellpost" : "Jana Holm"}
        error={missing && "Give it a name."}
      />
      {/* What it will be, or the one that is there. It keeps its place, so nothing jumps. */}
      <div
        className={cn(
          "-mt-(--space-2) flex min-h-(--item-h) items-center gap-2.5 rounded-lg py-1.5",
          (twin ?? draft) && "bg-(--wash) px-(--space-3)",
        )}
      >
        {twin ? (
          <>
            <RecordMark rec={twin.rec} size="md" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{twin.rec.name}</span>
              <span className="truncate text-text-2">
                {twin.sure ? "Already here" : "Might be the same"}. {twin.why}
              </span>
            </span>
            <Button type="button" variant="outline" size="sm" onClick={() => open(twin.rec.ref)}>
              Open
            </Button>
          </>
        ) : draft ? (
          <>
            <RecordMark rec={draft} size="md" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">{draft.name}</span>
              <span className="truncate text-text-2">
                {kind === "company"
                  ? String(said.domain ?? "") || "New company"
                  : [
                      said.email,
                      fresh
                        ? `${fresh}, a new company`
                        : recordIn(data, String(company ?? ""))?.name,
                    ]
                      .filter(Boolean)
                      .join(", ") || "New contact"}
              </span>
            </span>
          </>
        ) : (
          <button
            type="button"
            onClick={() => openWindow("paste", { kind, ...(ask.list ? { list: ask.list } : {}) })}
            className="flex flex-1 items-center gap-2 rounded-md text-left text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ClipboardPaste className="size-4 text-icon" />
            Paste several {many}
          </button>
        )}
      </div>
      {FIELDS[kind].map((row) => (
        <div key={row.join()} className="flex gap-(--space-3)">
          {row.map((id) => {
            const field = fieldAt(data, kind, id);
            // An address in the first line fills its own field too.
            const from = id === "email" || id === "domain" ? read?.values[id] : undefined;
            return field ? (
              <FormField
                key={id}
                kind={kind}
                field={field}
                value={id === "company" ? company : values[id]}
                placeholder={
                  id === "company" && fresh
                    ? fresh
                    : typeof from === "string"
                      ? from
                      : (HINTS[id] ?? "")
                }
                onChange={(value) => set(id, value)}
              />
            ) : null;
          })}
        </div>
      ))}
      <AskedFields kind={kind} values={values} onChange={set} />
    </FormWindow>
  );
}
