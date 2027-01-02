import { useId, useRef, useState, type SubmitEvent } from "react";

import { Alert, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent } from "@/components/ui/popover";
import type { Adds } from "@/features/native-blocks/crm/add-record";
import { AskedFields } from "@/features/native-blocks/crm/asked-fields";
import { saving } from "@/features/native-blocks/crm/draft";
import { isTyped, type Draft } from "@/features/native-blocks/crm/making";
import {
  Chosen,
  DayField,
  Labelled,
  Line,
  Opener,
  type Name,
} from "@/features/native-blocks/crm/fields";
import { isGone, isOwn, unread } from "@/features/native-blocks/crm/own-values";
import { useSending, whyNot } from "@/features/native-blocks/crm/sending";
import { ValueFields } from "@/features/records/edit-value";
import { PickMany } from "@/features/records/picker";
import { NewMark, RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { partsIn, readParts, textIn } from "@/lib/value-parts";
import { newName } from "@/sync/records/newcomers";
import type { Field } from "@/sync/records/types";
import { useFields, useLists } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { isWithSomebody, stageOf } from "./deal-draft";
import { stepOf, Understood } from "@/features/native-blocks/crm/tasks/next-step";
import { useDoer } from "@/features/native-blocks/crm/tasks/owner-for";
import { LostFields } from "./lost-fields";
import { Twins } from "./twins";
import { useDealDraft } from "./use-deal-draft";

/** What is wrong with each line, and with all of it. A field of the team has its key. */
type Wrong = Partial<Record<string, string | undefined>>;
/** The field of the window that a field of the record is typed in, where that is another one. */
const lineOf: Record<string, string> = { name: "about" };

/** A new deal from anywhere. It is with a company or a contact, and either can be made with it. */
export function NewDeal({ known, show, close, finalFocus }: Adds) {
  const { records, me, zone } = useSource();
  const doer = useDoer();
  const today = useToday(zone);
  const { draft, change, setDraft, fields, typeOf, called, withContacts } = useDealDraft(known);
  const sending = useSending();
  const { state } = sending;
  const [wrong, setWrong] = useState<Wrong>({});
  const box = useRef<HTMLFormElement>(null);
  /** How many of the records that were sent are its next step. */
  const steps = useRef(0);
  useFields(records, "task");
  useOpenForm(true);
  useTypedForm(isTyped(draft));
  const isFixed = state !== undefined;
  /** The day on which they typed the next step, so that its words keep their meaning. */
  const [stepOn, setStepOn] = useState(today);
  const stage = stageOf(draft, fields);

  const say = (patch: Partial<Draft>) => {
    change(patch);
    const said = Object.fromEntries(Object.keys(patch).map((name) => [name, undefined]));
    setWrong((now) => ({ ...now, ...said, all: undefined }));
  };
  const setOwn = (field: string, value: string) => {
    setDraft((now) => ({ ...now, own: { ...now.own, [field]: value } }));
    setWrong((now) => ({ ...now, [field]: undefined, all: undefined }));
  };
  const line = (name: Name) => ({
    ...{ name, value: draft[name] ?? "", change: (value: string) => say({ [name]: value }) },
    ...{ wrong: wrong[name], readOnly: isFixed },
  });
  function refuse(name: string, why: string) {
    const at = box.current?.querySelector<HTMLElement>(`[name="${name}"]`);
    // What a filter brought along can have no line here.
    setWrong({ [at ? name : "all"]: why });
    at?.focus();
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state === "saving" || !fields) return;
    let result: Awaited<ReturnType<typeof sending.send>>;
    if (state === "unknown") result = await sending.send();
    else {
      if (!isWithSomebody(draft)) return refuse("company", "Choose a company or a contact.");
      const bad = box.current?.querySelector<HTMLElement>("fieldset input[aria-invalid=true]");
      if (bad) return bad.focus();
      if (stage?.means === "lost" && !draft.lost_because)
        return refuse("lost_because", "Choose a reason.");
      const unclear = unread(draft, fields);
      if (unclear) return refuse(...unclear);
      const id = crypto.randomUUID();
      const deal = saving("deal", draft, undefined, id, "", records);
      // The step is first, because the last one is what somebody is after.
      const step = stepOf(draft.step, stepOn, { kind: "deal", id }, doer(draft.owner ?? me));
      const all = [...step, ...deal];
      steps.current = step.length;
      result = await sending.send({ all, says: `${called || "Somebody"} has a new deal` });
    }
    if (!result) return;
    if ("id" in result) return show("deal", result.id);
    const [{ at: which, field } = {}] = result.problems;
    if ((which ?? steps.current) < steps.current)
      return refuse("step", whyNot(result.problems, records.fields("task")).why);
    // Somebody deleted it a moment ago. Its line says so, and everything else can be added.
    if (await isGone(records, "deal", field)) return refuse(field!, "");
    const { name = "", why } = whyNot(result.problems, records.fields("deal"));
    const at = lineOf[name] ?? name;
    if (name && (at in draft || isOwn(at) || at === "contacts")) refuse(at, why);
    else setWrong({ all: why });
  }

  const money = typeOf("value");
  return (
    <FormWindow title="New deal" isSheet finalFocus={finalFocus}>
      <form
        ref={box}
        noValidate
        className="flex min-w-0 flex-col gap-(--space-4)"
        onSubmit={(event) => void submit(event)}
      >
        <div className="flex gap-(--space-3)">
          <Chosen
            {...line("company")}
            label="Company"
            is={typeOf("company")}
            nothing={draft.company ? "No company" : undefined}
            empty="Find or add"
            search="Find or add a company"
            autoFocus
          />
          <Contacts
            is={typeOf("contacts")}
            {...{ draft }}
            wrong={wrong.contacts}
            readOnly={isFixed}
            pick={(contacts) => say(withContacts(contacts))}
          />
        </div>
        <Twins {...draft} />
        <Line {...line("about")} label="What it is about" placeholder="Pilot, 25 seats, renewal" />
        {money?.type === "money" ? (
          <Worth
            text={draft.value}
            currencies={money.currencies}
            change={(value) => say({ value })}
            readOnly={isFixed}
            refused={wrong.value}
          />
        ) : (
          // So long nobody knows in which currencies.
          <div className="h-[calc(var(--ctl)+var(--space-6))]" />
        )}
        <div className="flex gap-(--space-3)">
          <Chosen
            {...line("stage")}
            value={draft.stage || stage?.id || ""}
            label="Stage"
            is={typeOf("stage")}
          />
          {stage?.means ? (
            <DayField
              {...line("closed")}
              value={draft.closed || today}
              label="Closed"
              isPast
              days={{ last: today }}
            />
          ) : (
            <DayField
              {...line("expected_close")}
              label="Expected close"
              empty="No date"
              nothing="No date"
            />
          )}
          <Chosen
            {...line("owner")}
            value={draft.owner ?? me}
            label="Owner"
            is={typeOf("owner")}
            nothing="Nobody"
          />
        </div>
        {stage?.means === "lost" && (
          <LostFields
            is={typeOf("lost_because")}
            {...{ draft, wrong }}
            change={say}
            readOnly={isFixed}
          />
        )}
        <AskedFields
          kind="deal"
          {...{ fields, draft, wrong }}
          change={setOwn}
          say={(field, why) => setWrong((now) => ({ ...now, [field]: why }))}
          readOnly={isFixed}
        />
        <Line
          {...line("step")}
          change={(step) => {
            if (!draft.step.trim()) setStepOn(today);
            say({ step });
          }}
          label="Next step"
          placeholder="Send proposal, Friday"
          hint={draft.step.trim() && <Understood line={draft.step} on={stepOn} />}
        />
        {wrong.all && <Alert>{wrong.all}</Alert>}
        {state === "unknown" && (
          <Alert>Could not confirm that this was saved. Try again. Nothing is added twice.</Alert>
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
            {state === "saving" ? "Adding…" : state === "unknown" ? "Try again" : "Add deal"}
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}

/** What it is worth, in four fields. They keep what somebody typed, whatever that comes to. */
function Worth({
  text,
  change,
  ...props
}: {
  text: string;
  change: (text: string) => void;
  currencies: string[];
  readOnly: boolean;
  refused: string | undefined;
}) {
  const [parts, setParts] = useState(() => partsIn(text, props.currencies));
  return (
    <ValueFields
      {...{ parts, ...props }}
      change={(next) => {
        setParts(next);
        const read = readParts(next);
        change("value" in read && !read.value ? "" : textIn(next));
      }}
    />
  );
}

/** Those who are in the deal. Whoever works at its company stands first. */
function Contacts({
  is,
  draft: { company, contacts },
  wrong,
  readOnly,
  pick,
}: {
  is: Field | undefined;
  draft: Pick<Draft, "company" | "contacts">;
  wrong: string | undefined;
  readOnly: boolean;
  pick: (contacts: string[]) => void;
}) {
  const { records } = useSource();
  const id = useId();
  const [isOpen, setOpen] = useState(false);
  const isThere = !!company && newName(company) === undefined;
  const at = { field: "companies", is: "is" as const, value: company ?? "" };
  const [theirs] = useLists(records, isThere ? [{ kind: "contact", where: [at] }] : [], true);
  const [first, ...others] = contacts;
  const name = first && (newName(first) ?? (records.called(first) || "No name"));
  const most = is?.most ?? 0;
  return (
    <Labelled {...{ id, wrong }} label="Contacts">
      <Popover open={isOpen} onOpenChange={(open) => setOpen(open && !readOnly && !!is)}>
        <Opener {...{ id }} name="contacts" aria-invalid={!!wrong}>
          {first ? (
            <>
              {newName(first) === undefined ? (
                <RecordMark kind="contact" name={name} />
              ) : (
                <NewMark kind="contact" />
              )}
              <span className="truncate">{name}</span>
              {newName(first) !== undefined && <span className="shrink-0 text-text-3">New</span>}
              {others.length > 0 && <span className="shrink-0 text-text-3">+{others.length}</span>}
            </>
          ) : (
            <span className="truncate text-text-3">Find or add</span>
          )}
        </Opener>
        <PopoverContent aria-label="Contacts" className="w-(--anchor-width) min-w-64">
          {is && (
            <PickMany
              sets
              {...{ is, most, pick }}
              label="Contacts"
              search="Find or add a contact"
              full={`${String(most)} are the most.`}
              value={contacts}
              near={theirs?.ids ?? []}
            />
          )}
        </PopoverContent>
      </Popover>
    </Labelled>
  );
}
