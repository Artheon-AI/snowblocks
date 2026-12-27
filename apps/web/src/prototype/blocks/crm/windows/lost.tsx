// PROTOTYPE ONLY. Why a deal was lost, and when it rests.
import { useState } from "react";

import { closeOverlay } from "../../../nav";
import { FormWindow } from "../../../shared/form-window";
import { told, type Ask } from "../actions";
import { at, dayLabel } from "../dates";
import { FormField } from "../form";
import { loseDeal, pauseDeal, recordIn, useCrm, type Field, type Value } from "../model";
import { optionChoices } from "../pickers";
import { cn } from "@/lib/utils";

export function LostWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const deal = recordIn(data, ask.refs?.[0]);
  const [reason, setReason] = useState("");
  const [again, setAgain] = useState<Value>(null);
  const [missing, setMissing] = useState(false);
  if (!deal) return null;
  const AGAIN: Field = { id: "tryAgain", name: "Try again on", type: "date" };
  return (
    <FormWindow
      title={`Why was ${deal.name} lost?`}
      submit="Move to Lost"
      close={closeOverlay}
      onSubmit={() => {
        if (!reason) return setMissing(true);
        const day = typeof again === "string" ? again : undefined;
        const commit = loseDeal(deal.ref, reason, day);
        closeOverlay();
        told(
          `${deal.name} moved to Lost`,
          commit,
          day ? `Its owner gets a task ${dayLabel(day)}` : undefined,
        );
      }}
    >
      <div role="radiogroup" aria-label="Reason" className="flex flex-col gap-0.5">
        {optionChoices(data.config.all.lostReasons).map(({ id, name }) => (
          <label
            key={id}
            className={cn(
              "flex h-(--ctl) cursor-pointer items-center gap-2.5 rounded-lg px-2.5 hover:bg-(--wash-hover) has-focus-visible:outline-2 has-focus-visible:outline-ring has-focus-visible:outline-solid",
              reason === id && "bg-(--wash-on) font-medium hover:bg-(--wash-on)",
            )}
          >
            <input
              type="radio"
              name="reason"
              className="size-3.5 accent-foreground outline-none"
              checked={reason === id}
              onChange={() => {
                setReason(id);
                setMissing(false);
              }}
            />
            {name}
          </label>
        ))}
        {missing && (
          <p role="alert" className="px-2.5 pt-1 text-destructive">
            Choose a reason.
          </p>
        )}
      </div>
      <FormField kind="deal" field={AGAIN} value={again} onChange={setAgain} placeholder="Never" />
    </FormWindow>
  );
}

export function PauseWindow({ ask }: { ask: Ask }) {
  const data = useCrm();
  const deal = recordIn(data, ask.refs?.[0]);
  const [until, setUntil] = useState<Value>(at(30));
  if (!deal) return null;
  const UNTIL: Field = { id: "pausedUntil", name: "Until", type: "date" };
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
      <FormField kind="deal" field={UNTIL} value={until} onChange={setUntil} />
    </FormWindow>
  );
}
