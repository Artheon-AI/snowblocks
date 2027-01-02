import { useEffect, useRef, useState, type FC, type SubmitEvent } from "react";

import { Alert, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import type { Adding, FieldType, SimilarTo } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { asked, readDraft, saving } from "./draft";
import { Line, type LineProps, type Name } from "./fields";
import { recordKinds } from "./kinds";
import { empty, isTyped, type Draft, type Known } from "./making";
import type { Read } from "./naming";
import { AskedFields } from "./asked-fields";
import { isGone, isOwn, unread } from "./own-values";
import { changedMeanwhile, notAccepted, useSending, whyNot } from "./sending";
import { isSame, Preview, TwinPreview } from "./twin";

/** So long nobody types before the instance is asked who is there already. */
const PAUSE = 200;

/** What the window for a new record of any kind is given. */
export type Adds = {
  /** What is known already, such as where a new contact works. */
  known?: Partial<Draft> | undefined;
  /** Closes the window and opens the new one, or the one that is here already. */
  show: (kind: RecordKind, id: string) => void;
  /** Leads to the page with all of its kind, where that is no table. */
  toAll: () => void;
  close: () => void;
  /** Whether the keyboard goes back to where it was. */
  finalFocus: () => HTMLElement | boolean;
};

/** What is asked in the window of a kind. */
export type Form = {
  /** The fields under the first line. */
  Fields: FC<{
    draft: Draft;
    /** What the first line says. */
    read: Read | undefined;
    /** The company that the address names. */
    brings: Known | undefined;
    line: (name: Name) => Omit<LineProps, "label">;
    typeOf: (field: string) => FieldType | undefined;
  }>;
  /** What stands under its name before it is saved. Without anything it says that it is new. */
  says: (draft: Draft, read: Read | undefined, brings: Known | undefined) => string;
  /** The field that cannot stay like this, and why. */
  lacks?: (draft: Draft, hasCompany: boolean) => [Name, string] | undefined;
};

/** The line of the window that a field of the record is typed in. */
const lineOf: Record<string, Name> = {
  ...{ emails: "email", phones: "phone", companies: "company", domains: "website" },
  ...{ first_name: "who", last_name: "who", name: "who" },
};

/**
 * A small window that adds a record. One line is enough: a website gives a company
 * its name, and an address gives a contact both a name and a company. What is there already says
 * so before there are two.
 */
export function AddRecord({
  kind,
  form,
  known: start,
  show,
  close,
  finalFocus,
}: Adds & { kind: RecordKind; form: Form }) {
  const { records } = useSource();
  const { fields } = useFields(records, kind);
  const [draft, setDraft] = useState<Draft>({ ...empty, ...start });
  const [answer, setAnswer] = useState<{ about: string; found: SimilarTo }>();
  const sending = useSending();
  const { state, setState } = sending;
  /** What is wrong with each line, and with all of it. A field of the team has its key. */
  const [wrong, setWrong] = useState<Partial<Record<string, string | undefined>>>({});
  const box = useRef<HTMLFormElement>(null);
  useOpenForm(true);
  useTypedForm(isTyped(draft));

  const { one, line: first } = recordKinds[kind];
  const { Fields, says, lacks } = form;
  const what = one.toLowerCase();
  const read = readDraft(kind, draft);
  const isBlank = !read;
  // Nobody is found by what the team asks for, or by an option.
  const about = JSON.stringify(
    asked(kind, { ...draft, own: {}, status: "", industry: "" }, records),
  );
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
  const setOwn = (field: string, value: string) => {
    setDraft((now) => ({ ...now, own: { ...now.own, [field]: value } }));
    setWrong((now) => ({ ...now, [field]: undefined, all: undefined }));
  };
  const refuse = (name: string, why: string) => {
    const at = box.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    // What a filter brought along can have no line here.
    setWrong({ [at ? name : "all"]: why });
    at?.focus();
  };
  const openTwin = () => show(twin!.kind as RecordKind, twin!.id);

  async function send(all?: Adding[]) {
    const result = await sending.send(all && { all });
    if (!result) return;
    if ("id" in result) return show(kind, result.id);
    // Somebody deleted it a moment ago. Its line says so, and everything else can be added.
    const [{ field } = {}] = result.problems;
    if (await isGone(records, kind, field)) return refuse(field!, "");
    const { name = "", why, want } = whyNot(result, records.fields(kind));
    // Somebody was quicker. The window says who has it now.
    if (why === changedMeanwhile) await ask(latest.current);
    if (isOwn(name)) return refuse(name, why);
    const line = lineOf[name] ?? (name as Name | "");
    if (!line || !(line in empty)) return setWrong({ all: name ? notAccepted : why });
    // The first line can be the address.
    const isFirst = !!draft.who.trim() && want === (read?.email ?? read?.website);
    refuse(isFirst ? "who" : line, why);
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving") return;
    if (state === "unknown") return send();
    if (isBlank) return refuse("who", "Give it a name.");
    if (isHere) return openTwin();
    const bad = unread(draft, fields);
    if (bad) return refuse(...bad);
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
    const missing = lacks?.(draft, !!now.links_to);
    if (missing) {
      setState(undefined);
      return refuse(...missing);
    }
    const [id, companyId] = [crypto.randomUUID(), crypto.randomUUID()];
    const all = saving(kind, draft, now.links_to ?? undefined, id, companyId, records);
    await send(all);
  }

  const typeOf = (name: string): FieldType | undefined => fields?.find((one) => one.field === name);
  const line = (name: Name) => ({
    ...{ name, value: draft[name] ?? "", change: set(name) },
    ...{ wrong: wrong[name], readOnly: isFixed },
  });
  const text = says(draft, read, brings) || `New ${what}`;
  return (
    <FormWindow title={`New ${what}`} isSheet finalFocus={finalFocus}>
      <form
        ref={box}
        noValidate
        className="flex min-w-0 flex-col gap-(--space-4)"
        onSubmit={(event) => void submit(event)}
      >
        <Line
          {...line("who")}
          label={first?.takes ?? "Name"}
          placeholder={first?.example ?? ""}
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
        <Fields {...{ draft, read, brings, line, typeOf }} />
        <AskedFields
          {...{ kind, fields, draft, wrong }}
          change={setOwn}
          say={(field, why) => setWrong((now) => ({ ...now, [field]: why }))}
          readOnly={isFixed}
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
