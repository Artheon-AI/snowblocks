import { Input } from "@base-ui/react/input";
import { useEffect, useId, useRef, useState, type ReactNode, type SubmitEvent } from "react";

import { Alert, field as fieldLook, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { invalid } from "@/features/records/notice";
import { Choice } from "@/features/records/picker";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { bareAddress } from "@/lib/links";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Adding, FieldType, SimilarTo } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { asked, empty, readDraft, saving, type Draft } from "./draft";
import { recordKinds } from "./kinds";
import { isSame, Preview, TwinPreview } from "./twin";

/** So long nobody types before the instance is asked who is there already. */
const PAUSE = 200;

type Name = Exclude<keyof Draft, "also">;
/** The line of the window that a field of the record is typed in. */
const lineOf: Record<string, Name> = {
  ...{ emails: "email", phones: "phone", companies: "company", domains: "website" },
  ...{ first_name: "who", last_name: "who", name: "who" },
};

/**
 * A small window that adds a contact or a company. One line is enough: a website gives a company
 * its name, and an address gives a contact both a name and a company. What is there already says
 * so before there are two.
 */
export function AddRecord({
  kind,
  known: start,
  added,
  close,
  finalFocus,
}: {
  kind: RecordKind;
  /** What is known already, such as where a new contact works. */
  known?: Partial<Draft> | undefined;
  /** It is saved under this ID. */
  added: (id: string) => void;
  close: () => void;
  /** Whether the keyboard goes back to where it was. */
  finalFocus: () => HTMLElement | boolean;
}) {
  const { records, open, me } = useSource();
  const { fields } = useFields(records, kind);
  const [draft, setDraft] = useState<Draft>({ ...empty, ...start });
  const [answer, setAnswer] = useState<{ about: string; found: SimilarTo }>();
  const [state, setState] = useState<"saving" | "unknown">();
  const [wrong, setWrong] = useState<Partial<Record<Name | "all", string | undefined>>>({});
  /** What was sent. A lost answer is asked for again with the same. */
  const sent = useRef<{ operation: string; all: Adding[] }>(undefined);
  const form = useRef<HTMLFormElement>(null);
  const typed: Name[] = ["who", "email", "phone", "title", "website", "location"];
  useOpenForm(true);
  useTypedForm(typed.some((name) => !!draft[name]));

  const { one } = recordKinds[kind];
  const what = one.toLowerCase();
  const read = readDraft(kind, draft);
  const isBlank = !read;
  const about = JSON.stringify(asked(kind, draft));
  const latest = useRef(about);
  useEffect(() => void (latest.current = about), [about]);
  /** Ask who is there already. Only the answer to what stands there now counts. */
  async function ask(text: string) {
    const found = await records.similar(kind, JSON.parse(text) as Adding["add"]);
    if (found && latest.current === text) setAnswer({ about: text, found });
    return found;
  }
  useEffect(() => {
    if (isBlank) return;
    const timer = setTimeout(() => void ask(about), PAUSE);
    return () => clearTimeout(timer);
    // The function only reads what is new in each drawing.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [about, isBlank]);
  // While they type the last answer stays, so that nothing below their hands jumps.
  const found = isBlank ? undefined : answer?.found;
  const [twin] = found?.similar[0]?.records ?? [];
  /** One about something that they changed since stops nobody, and nobody can use it. */
  const isLate = answer?.about !== about;
  const isHere = !isLate && !!twin && isSame(twin);
  /** The part after the @ names the company, unless somebody chose one. */
  const brings = draft.company === undefined ? (found?.links_to ?? undefined) : undefined;
  const isFixed = state !== undefined;

  const set = (name: Name) => (value: string) => {
    setDraft((now) => ({ ...now, [name]: value }));
    setWrong((now) => ({ ...now, [name]: undefined, all: undefined }));
  };
  const refuse = (name: Name, why: string) => {
    setWrong({ [name]: why });
    form.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  };
  const openTwin = () => {
    close();
    open(twin!.kind as RecordKind, twin!.id);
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
    const isFirst = !!draft.who.trim() && problem?.want === (read?.email ?? read?.website);
    refuse(isFirst ? "who" : line, invalid(field));
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    if (state === "unknown") return send();
    if (isBlank) return refuse("who", "Give it a name.");
    if (isHere) return openTwin();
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
    status?.type === "choice" ? status.options.find(({ means }) => means === "prospect")?.id : "";
  const line = (name: Name) => ({
    ...{ name, value: draft[name] ?? "", change: set(name) },
    ...{ wrong: wrong[name], readOnly: isFixed },
  });
  const company = draft.company
    ? undefined
    : brings && (brings.id ? brings.name : `${brings.name}, a new company`);
  const text =
    kind === "company"
      ? bareAddress(draft.website.trim() || read?.website || "") || "New company"
      : [draft.email.trim() || read?.email, company].filter(Boolean).join(", ") || "New contact";
  return (
    <FormWindow title={`New ${what}`} isSheet finalFocus={finalFocus}>
      <form
        ref={form}
        noValidate
        className="flex min-w-0 flex-col gap-(--space-4)"
        onSubmit={(event) => void submit(event)}
      >
        <Line
          {...line("who")}
          label={kind === "contact" ? "Name or email address" : "Name or website"}
          placeholder={kind === "contact" ? "Jana Holm" : "Fjellpost"}
          autoFocus
        />
        {twin ? (
          <TwinPreview
            {...{ twin, isLate }}
            open={openTwin}
            bringBack={() => {
              close();
              records.restore({ kind: twin.kind, id: twin.id });
            }}
          />
        ) : (
          <Preview {...{ kind, text }} name={read && (read.name || read.email)} />
        )}
        {kind === "contact" ? (
          <>
            <Line
              {...line("email")}
              label="Email"
              inputMode="email"
              placeholder={(draft.who.trim() && read?.email) || "name@company.example"}
            />
            <Chosen
              {...line("company")}
              label="Company"
              is={typeOf("companies")}
              nothing="No company"
              empty="No company"
            >
              {brings && (
                <span
                  className={cn("flex min-w-0 items-center gap-1.5", !brings.id && "text-text-3")}
                >
                  {brings.id && (
                    <RecordMark kind="company" name={brings.name} className="size-4 text-[9px]" />
                  )}
                  <span className="truncate">{brings.name}</span>
                </span>
              )}
            </Chosen>
            <div className="flex gap-(--space-3)">
              <Line {...line("title")} label="Job title" />
              <Line {...line("phone")} label="Phone" inputMode="tel" />
            </div>
          </>
        ) : (
          <>
            <Line
              {...line("website")}
              label="Website"
              inputMode="url"
              placeholder={(draft.who.trim() && read?.website) || "company.example"}
            />
            <div className="flex gap-(--space-3)">
              <Chosen
                {...line("status")}
                value={draft.status || starts || ""}
                label="Status"
                is={status}
              />
              <Chosen
                {...line("owner")}
                value={draft.owner ?? me}
                label="Owner"
                is={typeOf("owner")}
                nothing="Nobody"
              />
            </div>
            <div className="flex gap-(--space-3)">
              <Chosen
                {...line("industry")}
                label="Industry"
                is={typeOf("industry")}
                nothing="Leave empty"
              />
              <Line {...line("location")} label="Location" />
            </div>
          </>
        )}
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
            disabled={state === "saving"}
            focusableWhenDisabled
          >
            {state === "saving"
              ? "Adding…"
              : state === "unknown"
                ? "Try again"
                : isHere
                  ? "Open it"
                  : twin && !isSame(twin)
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
  children,
}: Pick<LineProps, "label" | "wrong"> & { id: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children}
      {wrong && (
        <p id={`${id}-note`} role="alert" className="text-pretty text-destructive">
          {wrong}
        </p>
      )}
    </div>
  );
}
function Line({
  label,
  change,
  wrong,
  ...input
}: LineProps & {
  inputMode?: "email" | "tel" | "url";
  autoFocus?: boolean;
  placeholder?: string;
}) {
  const id = useId();
  return (
    <Labelled {...{ id, label, wrong }}>
      <Input
        id={id}
        autoComplete="off"
        autoCapitalize={input.inputMode ? "none" : undefined}
        spellCheck={false}
        aria-invalid={!!wrong}
        aria-describedby={wrong ? `${id}-note` : undefined}
        className={cn(fieldLook, "w-full")}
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
  empty: placeholder = "None",
  children,
}: LineProps & {
  /** Nothing until the instance said what there is to choose. */
  is: FieldType | undefined;
  nothing?: string;
  /** Stands there until they choose. */
  empty?: string;
  /** What it will be without a choice. */
  children?: ReactNode;
}) {
  const id = useId();
  const look =
    "h-(--ctl) rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 shadow-(--sh-card) hover:bg-(--card-hover) max-sm:h-11";
  return (
    <Labelled {...{ id, label, wrong }}>
      {is ? (
        <Choice
          {...{ id, name, is, label, nothing }}
          now={value}
          choose={change}
          disabled={readOnly}
          aria-invalid={!!wrong}
          className={look}
        >
          {value
            ? undefined
            : children || <span className="truncate text-text-3">{placeholder}</span>}
        </Choice>
      ) : (
        <div className={look} />
      )}
    </Labelled>
  );
}
