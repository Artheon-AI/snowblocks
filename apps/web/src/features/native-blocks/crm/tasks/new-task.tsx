import { useId, useRef, useState, type SubmitEvent } from "react";

import { Alert, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import type { Adds } from "@/features/native-blocks/crm/add-record";
import { Chosen, Line } from "@/features/native-blocks/crm/fields";
import { useSending, whyNot } from "@/features/native-blocks/crm/sending";
import { About } from "@/features/records/about";
import { useNotice } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { wholeDay } from "@/lib/days";
import { hasPage } from "@/lib/kinds";
import { useToday } from "@/lib/today";
import type { Named } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { readLine } from "./line";
import { useOwnerFor } from "./owner-for";
import { recordNamed, useRecordIn } from "./names";

type Wrong = { line?: string | undefined; all?: string | undefined };

/** A new task from anywhere, about the record that was open, one that its line names, or nothing. */
export function NewTask({ known, toTasks, close, finalFocus }: Adds) {
  const { records, zone, open } = useSource();
  const ownerFor = useOwnerFor();
  const { tell } = useNotice();
  const today = useToday(zone);
  const { fields } = useFields(records, "task");
  const [text, setText] = useState("");
  /** The day on which they began to type it. */
  const [on, setOn] = useState(today);
  const [owner, setOwner] = useState(() => ownerFor(known?.records?.[0]));
  /** What the line names counts until somebody chooses. */
  const [chosen, setChosen] = useState<Named[] | undefined>(
    known?.records?.length ? known.records : undefined,
  );
  const [wrong, setWrong] = useState<Wrong>({});
  const [isLooking, setLooking] = useState(false);
  const sending = useSending();
  const { state } = sending;
  const box = useRef<HTMLFormElement>(null);
  const id = useId();
  useOpenForm(true);
  useTypedForm(!!text.trim());

  const read = readLine(text, on);
  const { record, isKnown } = useRecordIn(read, !!chosen);
  const about = chosen ?? (record ? [{ kind: record.kind, id: record.id }] : []);
  const isBusy = state === "saving" || isLooking;
  const isFixed = isBusy || state === "unknown";
  const typeOf = (name: string) => fields?.find(({ field }) => field === name);
  const is = typeOf("about");

  function refuse(why: string) {
    setWrong({ line: why });
    box.current?.querySelector("input")?.focus();
  }
  /** What it is about. Whoever is quicker than the search waits for it. */
  async function named() {
    if (chosen || record || isKnown) return about;
    setLooking(true);
    const found = await recordNamed(records, read);
    setLooking(false);
    return found && (found.record ? [{ kind: found.record.kind, id: found.record.id }] : []);
  }
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy) return;
    let result: Awaited<ReturnType<typeof sending.send>>;
    let first: Named | undefined = about[0];
    if (state === "unknown") result = await sending.send();
    else {
      if (!read.title) return refuse("Type the task.");
      const links = await named();
      if (!links)
        return setWrong({ all: "Could not find out what it is about. Choose it, or try again." });
      [first] = links;
      // Whoever tries again after a lost answer sends the same.
      if (!chosen) setChosen(links);
      const add = {
        ...{ title: read.title, owner: owner || null },
        ...(read.day && { due: read.day }),
        ...(links.length && { about: links }),
      };
      const task = { kind: "task", id: crypto.randomUUID(), add };
      result = await sending.send({ all: [task], isSilent: true });
    }
    if (!result) return;
    if ("id" in result) {
      close();
      const to = first;
      return tell("task", {
        ...{ said: "Task added", passes: true },
        does: {
          name: "Open",
          act: () => (to && hasPage(to.kind) ? open(to.kind, to.id) : toTasks()),
        },
      });
    }
    const { name, why } = whyNot(result.problems, fields);
    if (name === "title") refuse(why);
    else setWrong({ all: why });
  }
  return (
    <FormWindow title="New task" isSheet finalFocus={finalFocus}>
      <form
        ref={box}
        noValidate
        className="flex min-w-0 flex-col gap-(--space-4)"
        onSubmit={(event) => void submit(event)}
      >
        <Line
          name="who"
          label="Task"
          value={text}
          change={(next) => {
            if (!text.trim()) setOn(today);
            setText(next);
            setWrong({});
          }}
          wrong={wrong.line}
          readOnly={isFixed}
          autoFocus
          placeholder="Send proposal, Friday"
          hint={
            <span className="text-text-2">
              {read.day ? `Due ${wholeDay(read.day)}` : "Add a day after a comma"}
            </span>
          }
        />
        <div
          role="group"
          aria-labelledby={id}
          className="flex min-w-0 flex-col items-start gap-(--space-1-5)"
        >
          <span {...{ id }} className="font-medium">
            About
          </span>
          <About
            ids={about.map((one) => one.id)}
            is={is?.type === "link" ? is : undefined}
            most={is?.most ?? 0}
            add={isFixed ? undefined : (one) => setChosen([...about, one])}
            remove={
              isFixed ? undefined : (gone) => setChosen(about.filter((one) => one.id !== gone))
            }
          />
        </div>
        <Chosen
          name="owner"
          label="Owner"
          value={owner}
          change={setOwner}
          is={typeOf("owner")}
          wrong={undefined}
          readOnly={isFixed}
          nothing="Nobody"
          empty="Nobody"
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
            disabled={isBusy}
            focusableWhenDisabled
          >
            {isBusy ? "Adding…" : state === "unknown" ? "Try again" : "Add task"}
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}
