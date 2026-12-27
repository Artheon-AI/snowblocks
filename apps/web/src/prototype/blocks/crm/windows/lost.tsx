// PROTOTYPE ONLY. Why deals were lost, and when one rests.
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { Textarea } from "../../../ui/textarea";
import { told, type Ask } from "../actions";
import { at, dayLabel, readDate } from "../dates";
import { ChoiceField } from "../choice-field";
import { FormField } from "../form";
import { loseDeals, pauseDeal, recordIn, stageOf, useCrm, type Field, type Value } from "../model";
import { optionChoices } from "../pickers";

const AGAIN: Field = { id: "tryAgain", name: "Try again on", type: "date" };
const UNTIL: Field = { id: "pausedUntil", name: "Until", type: "date" };
const text = (value: Value) => (typeof value === "string" ? value : "");

export function LostWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const deals = (ask.refs ?? []).flatMap((ref) => recordIn(data, ref) ?? []);
  const [first] = deals;
  const lost = first && stageOf(data, first.values.stage)?.end === "lost";
  const [reason, setReason] = useState(lost ? text(first.values.lostReason) : "");
  const [note, setNote] = useState(lost ? text(first.values.lostNote) : "");
  const [again, setAgain] = useState<Value>(lost ? first.values.tryAgain : null);
  const [missing, setMissing] = useState(false);
  if (!first) return null;
  const what = deals.length === 1 ? first.name : `${String(deals.length)} deals`;
  return (
    <FormWindow
      title={deals.length === 1 ? `Why was ${what} lost?` : `Why were ${what} lost?`}
      submit={lost ? "Save" : "Move to Lost"}
      close={closeOverlay}
      onSubmit={() => {
        if (!reason) return setMissing(true);
        const day = text(again);
        const commit = loseDeals(
          deals.map((deal) => deal.ref),
          { reason, note: note.trim(), ...(day ? { tryAgain: day } : {}) },
        );
        closeOverlay();
        told(
          lost ? `Changed why ${what} was lost` : `${what} moved to Lost`,
          commit,
          day && day !== first.values.tryAgain
            ? `A task to try again is due ${dayLabel(day)}`
            : undefined,
        );
      }}
    >
      <ChoiceField
        label="Reason"
        choices={optionChoices(data.config.all.lostReasons)}
        value={reason}
        onChange={(next) => {
          setReason(next);
          setMissing(false);
        }}
        error={missing && "Choose a reason."}
      />
      <Textarea
        aria-label="Note"
        placeholder="What would have won it?"
        className="min-h-16"
        value={note}
        onChange={(event) => setNote(event.target.value)}
      />
      <FormField kind="deal" field={AGAIN} value={again} onChange={setAgain} placeholder="Never" />
    </FormWindow>
  );
}

const SOON: [string, string][] = [
  ["Next week", readDate("next week") ?? at(7)],
  ["Two weeks", at(14)],
  ["A month", at(30)],
  ["Three months", at(91)],
];

export function PauseWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const deal = recordIn(data, ask.refs?.[0]);
  const [until, setUntil] = useState<Value>(at(30));
  if (!deal) return null;
  return (
    <FormWindow
      title={`Pause ${deal.name}`}
      submit="Pause"
      close={closeOverlay}
      onSubmit={() => {
        if (typeof until !== "string") return;
        closeOverlay();
        told(`${deal.name} is paused until ${dayLabel(until)}`, pauseDeal(deal.ref, until));
      }}
    >
      <ChoiceField
        label="How long"
        choices={SOON.map(([name, day]) => ({ id: day, name }))}
        value={text(until)}
        onChange={setUntil}
      />
      <FormField kind="deal" field={UNTIL} value={until} onChange={setUntil} />
    </FormWindow>
  );
}
