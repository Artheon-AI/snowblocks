import { Input } from "@base-ui/react/input";
import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { Alert, field as fieldLook, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { invalid } from "@/features/records/notice";
import { Choice } from "@/features/records/picker";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Adding, FieldType, SimilarTo } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { asked, empty, isAddress, saving, type Draft } from "./draft";
import { recordKinds } from "./kinds";
import { Alike, isSame } from "./alike";

/** So long nobody types before the instance is asked who is there already. */
const PAUSE = 200;

type Name = keyof Draft;
/** The line of the window that a field of the record is typed in. */
const lineOf: Record<string, Name> = {
  ...{ emails: "email", phones: "phone", companies: "company", domains: "website" },
  ...{ first_name: "who", last_name: "who", name: "who" },
};

/** A small window that adds a contact or a company, and knows who is there already. */
export function AddRecord({
  kind,
  company,
  added,
  close,
  finalFocus,
}: {
  kind: RecordKind;
  /** Where a new contact works, if that is known already. */
  company: string | undefined;
  /** It is saved under this ID. */
  added: (id: string) => void;
  close: () => void;
  /** Whether the keyboard goes back to where it was. */
  finalFocus: () => HTMLElement | boolean;
}) {
  const { records, open } = useSource();
  const { fields } = useFields(records, kind);
  const [draft, setDraft] = useState<Draft>({ ...empty, company });
  const [answer, setAnswer] = useState<{ about: string; found: SimilarTo }>();
  const [state, setState] = useState<"saving" | "unknown">();
  const [wrong, setWrong] = useState<Partial<Record<Name | "all", string | undefined>>>({});
  /** What was sent. A lost answer is asked for again with the same. */
  const sent = useRef<{ operation: string; all: Adding[] }>(undefined);
  const form = useRef<HTMLFormElement>(null);
  useOpenForm(true);
  useTypedForm(Object.entries({ ...draft, company: "" }).some(([, text]) => !!text));

  const { one } = recordKinds[kind];
  const what = one.toLowerCase();
  const about = JSON.stringify(asked(kind, draft));
  const latest = useRef(about);
  useEffect(() => void (latest.current = about), [about]);
  /** Ask who is there already. Only the answer to what stands there now counts. */
  async function ask(text: string) {
    const found = await records.similar(kind, JSON.parse(text) as Adding["add"]);
    if (found && latest.current === text) setAnswer({ about: text, found });
    return found;
  }
  const isBlank = !draft.who.trim() && !draft.email.trim() && !draft.website.trim();
  useEffect(() => {
    if (isBlank) return;
    const timer = setTimeout(() => void ask(about), PAUSE);
    return () => clearTimeout(timer);
    // The function only reads what is new in each drawing.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [about, isBlank]);
  // While they type the last answer stays, so that nothing below their hands jumps.
  const found = isBlank ? undefined : answer?.found;
  const alike = found?.similar[0]?.records ?? [];
  /** One about an address that they changed since stops nobody. */
  const isHere = answer?.about === about && alike.some(isSame);
  const known = found?.links_to ?? undefined;
  const isFixed = state !== undefined;

  const set = (name: Name) => (value: string) => {
    setDraft((now) => ({ ...now, [name]: value }));
    setWrong((now) => ({ ...now, [name]: undefined, all: undefined }));
  };
  const refuse = (name: Name, why: string) => {
    setWrong({ [name]: why });
    form.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  };

  async function send() {
    setState("saving");
    const { operation, all } = sent.current!;
    const result = await records.add(operation, all);
    if (!result) return setState("unknown");
    sent.current = undefined;
    if ("also" in result) return added(all.at(-1)!.id);
    setState(undefined);
    const [problem] = result.problems;
    if (problem?.reason === "taken" || problem?.reason === "missing") {
      // Somebody was quicker. The window says who has it now.
      await ask(latest.current);
      return setWrong({ all: "Something here changed meanwhile. Check it and try again." });
    }
    // It is of both names together.
    if (kind === "contact" && problem?.field === "name")
      return refuse("who", "This name is too long.");
    const field = fields?.find((one) => one.field === problem?.field);
    const line = lineOf[problem?.field ?? ""] ?? (problem?.field as Name | undefined);
    if (!field || !line || !(line in empty))
      return setWrong({ all: "This was not accepted. Check your access and try again." });
    // The first line can be the address.
    const isFirst = isAddress(kind, draft) && problem?.want === draft.who.trim();
    refuse(isFirst ? "who" : line, invalid(field));
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    if (state === "unknown") return send();
    if (isBlank)
      return refuse(
        "who",
        `Type a name or ${kind === "contact" ? "an email address" : "a website"}.`,
      );
    setState("saving");
    // Whoever is quick hears it before it is saved as well.
    const isNew = answer?.about !== about;
    const now = isNew ? await ask(about) : answer.found;
    if (!now) {
      setState(undefined);
      return setWrong({ all: `Could not check whether this ${what} is here. Try again.` });
    }
    const others = now.similar[0]?.records ?? [];
    if (others.some(isSame) || (isNew && others.length)) return setState(undefined);
    if (draft.title.trim() && !draft.company && !(draft.company === undefined && now.links_to)) {
      setState(undefined);
      return refuse("title", "A job title needs a company.");
    }
    const [id, companyId] = [crypto.randomUUID(), crypto.randomUUID()];
    const all = saving(kind, draft, now.links_to ?? undefined, id, companyId);
    sent.current = { operation: crypto.randomUUID(), all };
    await send();
  }

  const typeOf = (name: string): FieldType | undefined => fields?.find((one) => one.field === name);
  const status = typeOf("status");
  /** What a new company starts with. */
  const starts =
    status?.type === "choice" && status.options.find(({ means }) => means === "prospect")?.name;
  const line = (name: Name) => ({
    ...{ name, value: draft[name] ?? "", change: set(name) },
    ...{ wrong: wrong[name], readOnly: isFixed },
  });
  return (
    <FormWindow title={`New ${what}`} finalFocus={finalFocus}>
      <form
        ref={form}
        noValidate
        className="flex flex-col gap-(--space-3)"
        onSubmit={(event) => void submit(event)}
      >
        <Line
          {...line("who")}
          label={kind === "contact" ? "Name or email address" : "Name or website"}
          hint={
            isAddress(kind, draft) &&
            (kind === "contact"
              ? "Added by this address, without a name."
              : "Added by this website, which also gives the name.")
          }
          autoFocus
        />
        {kind === "contact" ? (
          <>
            <Line {...line("email")} label="Email address" inputMode="email" />
            <div className="grid gap-(--space-3) sm:grid-cols-2">
              <Chosen
                {...line("company")}
                label="Company"
                is={typeOf("companies")}
                nothing="No company"
                empty={
                  draft.company === "" ? "No company" : known ? known.name : "Choose a company"
                }
              />
              <Line {...line("title")} label="Job title" />
            </div>
            {known && draft.company === undefined && (
              <p role="status" className="-mt-1 flex flex-wrap items-center gap-x-2 text-text-2">
                <span className="min-w-0 wrap-anywhere">
                  {known.id ? "Will be linked to" : "Will create the company"} {known.name}
                </span>
                <button
                  type="button"
                  disabled={isFixed}
                  onClick={() => {
                    set("company")("");
                    form.current?.querySelector<HTMLElement>('[name="company"]')?.focus();
                  }}
                  className="rounded-sm underline decoration-hair-3 underline-offset-[3px] hover:text-foreground hover:decoration-foreground max-sm:min-h-11"
                >
                  No company
                </button>
              </p>
            )}
            <Line {...line("phone")} label="Phone" inputMode="tel" />
          </>
        ) : (
          <>
            <Line {...line("website")} label="Website" inputMode="url" />
            <div className="grid gap-(--space-3) sm:grid-cols-2">
              <Chosen {...line("status")} label="Status" is={status} empty={starts || ""} />
              <Chosen {...line("owner")} label="Owner" is={typeOf("owner")} empty="You" />
              <Chosen
                {...line("industry")}
                label="Industry"
                is={typeOf("industry")}
                nothing="Leave empty"
                empty="Choose an industry"
              />
              <Line {...line("location")} label="Location" />
            </div>
          </>
        )}
        <Alike
          records={alike}
          open={(to, id) => {
            close();
            open(to, id);
          }}
          bringBack={(kind, id) => {
            close();
            records.restore({ kind, id });
          }}
        />
        {wrong.all && <Alert>{wrong.all}</Alert>}
        {state === "unknown" && (
          <Alert>Could not confirm that this was saved. Try again. Nobody is added twice.</Alert>
        )}
        <div className="mt-1 flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={state === "saving"}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={state === "saving" || isHere}
            focusableWhenDisabled
          >
            {state === "saving"
              ? "Adding…"
              : state === "unknown"
                ? "Try again"
                : alike.length && !isHere
                  ? "Add anyway"
                  : `Add ${what}`}
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}

type LineProps = {
  name: Name;
  label: string;
  value: string;
  change: (value: string) => void;
  wrong: string | undefined;
  readOnly: boolean;
};
function Labelled({
  id,
  label,
  wrong,
  hint,
  children,
}: Pick<LineProps, "label" | "wrong"> & { id: string; hint?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-(--space-1-5)">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children}
      {wrong ? (
        <p id={`${id}-note`} role="alert" className="text-pretty text-destructive">
          {wrong}
        </p>
      ) : (
        hint && (
          <p id={`${id}-note`} className="text-pretty text-text-2">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
function Line({
  label,
  change,
  wrong,
  hint,
  ...input
}: LineProps & { hint?: ReactNode; inputMode?: "email" | "tel" | "url"; autoFocus?: boolean }) {
  const id = useId();
  return (
    <Labelled {...{ id, label, wrong, hint }}>
      <Input
        id={id}
        autoComplete="off"
        autoCapitalize={input.inputMode ? "none" : undefined}
        spellCheck={false}
        aria-invalid={!!wrong}
        aria-describedby={wrong || hint ? `${id}-note` : undefined}
        className={fieldLook}
        onChange={(event) => change(event.target.value)}
        {...input}
      />
    </Labelled>
  );
}
function Chosen({
  name,
  label,
  value,
  change,
  wrong,
  readOnly,
  is,
  nothing,
  empty: placeholder,
}: LineProps & {
  /** Nothing until the instance said what there is to choose. */
  is: FieldType | undefined;
  nothing?: string;
  /** Stands there until they choose: what it will be then. */
  empty: string;
}) {
  const id = useId();
  return (
    <Labelled {...{ id, label, wrong }}>
      {is ? (
        <Choice
          {...{ id, name, is, label, nothing }}
          now={value}
          choose={change}
          disabled={readOnly}
          aria-invalid={!!wrong}
          className={cn(fieldLook, "gap-2")}
        >
          {value ? undefined : <span className="truncate text-text-2">{placeholder}</span>}
        </Choice>
      ) : (
        <div className={fieldLook} />
      )}
    </Labelled>
  );
}
