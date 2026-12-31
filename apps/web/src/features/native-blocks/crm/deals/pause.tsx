import { useState, type SubmitEvent } from "react";

import { FormWindow } from "@/components/form-window";
import { Chips, DayField } from "@/features/native-blocks/crm/fields";
import { useSource } from "@/features/records/source";
import { addDays, readDay } from "@/lib/days";
import { useToday } from "@/lib/today";
import { useOf } from "@/sync/records/use-records";
import { useOpenForm } from "@/sync/unsaved";
import { FormButtons } from "./form-buttons";
import { useRest } from "./use-ending";

/** How long a deal rests. */
export function PauseWindow({
  id,
  close,
  finalFocus,
}: {
  id: string;
  close: () => void;
  finalFocus: () => HTMLElement | boolean;
}) {
  const { records, zone } = useSource();
  const rest = useRest();
  const name = useOf(records, id, () => records.called(id)) || "No name";
  const today = useToday(zone);
  const [until, setUntil] = useState(() => addDays(today, 30));
  const [wrong, setWrong] = useState<string>();
  useOpenForm(true);
  const change = (day: string) => {
    setUntil(day);
    setWrong(undefined);
  };
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const bars = records.barred({ kind: "deal", id, column: "paused_until" });
    if (bars || !until) return setWrong(bars ?? "Choose a day.");
    close();
    void rest(id, until);
  }
  const soon = [
    { id: readDay("next week", today) ?? addDays(today, 7), name: "Next week" },
    { id: addDays(today, 14), name: "Two weeks" },
    { id: addDays(today, 30), name: "A month" },
    { id: addDays(today, 91), name: "Three months" },
  ];
  return (
    <FormWindow title={`Pause ${name}`} isSheet finalFocus={finalFocus}>
      <form noValidate className="flex min-w-0 flex-col gap-(--space-4)" onSubmit={submit}>
        <Chips name="how_long" label="How long" choices={soon} value={until} {...{ change }} />
        <DayField
          name="paused_until"
          label="Until"
          value={until}
          {...{ change, wrong }}
          readOnly={false}
          empty="No date"
          nothing="No date"
          days={{ first: addDays(today, 1) }}
        />
        <FormButtons does="Pause" {...{ close }} />
      </form>
    </FormWindow>
  );
}
