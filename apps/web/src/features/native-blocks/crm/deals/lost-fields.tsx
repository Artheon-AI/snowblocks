import { useId } from "react";

import { DayField } from "@/features/native-blocks/crm/fields";
import { useSource } from "@/features/records/source";
import { todayIn } from "@/lib/days";
import { cn } from "@/lib/utils";
import type { Draft } from "@/features/native-blocks/crm/making";
import type { FieldType } from "@/sync/records/types";

type Lost = Pick<Draft, "lost_because" | "lost_note" | "try_again_on">;

/** Why a deal was lost, what somebody notes about that, and when to try again. */
export function LostFields({
  is,
  draft,
  change,
  wrong,
  readOnly,
}: {
  /** The reasons. Nothing until the instance said them. */
  is: FieldType | undefined;
  draft: Lost;
  change: (patch: Partial<Lost>) => void;
  /** What is wrong with each of them. */
  wrong: Partial<Record<keyof Lost, string | undefined>>;
  readOnly: boolean;
}) {
  const id = useId();
  const today = todayIn(useSource().zone);
  const reasons = is?.type === "choice" ? is.options.filter(({ removed }) => !removed) : [];
  const why = wrong.lost_because;
  return (
    <>
      <fieldset
        className="flex min-w-0 flex-col"
        aria-describedby={why ? `${id}-why` : undefined}
        disabled={readOnly}
      >
        <legend className="mb-(--space-1-5) font-medium">Reason</legend>
        <div className="flex flex-wrap gap-1.5">
          {reasons.map((reason) => (
            <label
              key={reason.id}
              className={cn(
                "flex h-(--ctl-sm) cursor-pointer items-center rounded-lg border border-hair-2 px-2.5 text-text-2 hover:bg-(--wash-hover) hover:text-foreground has-checked:border-foreground has-checked:bg-(--wash-on) has-checked:font-medium has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 max-sm:h-11",
                why && "border-destructive",
              )}
            >
              <input
                type="radio"
                name="lost_because"
                className="sr-only"
                checked={draft.lost_because === reason.id}
                onChange={() => change({ lost_because: reason.id })}
              />
              {reason.name}
            </label>
          ))}
        </div>
        {why && (
          <p id={`${id}-why`} role="alert" className="pt-(--space-1-5) text-destructive">
            {why}
          </p>
        )}
      </fieldset>
      <div className="flex min-w-0 flex-col gap-(--space-1-5)">
        <textarea
          name="lost_note"
          aria-label="Note"
          aria-invalid={!!wrong.lost_note}
          placeholder="What would have won it?"
          value={draft.lost_note}
          readOnly={readOnly}
          onChange={(event) => change({ lost_note: event.target.value })}
          className="surface-field field-sizing-content min-h-16 w-full rounded-lg px-2.5 py-1.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:text-base"
        />
        {wrong.lost_note && (
          <p role="alert" className="text-destructive">
            {wrong.lost_note}
          </p>
        )}
      </div>
      <DayField
        name="try_again_on"
        label="Try again on"
        value={draft.try_again_on}
        change={(day) => change({ try_again_on: day })}
        wrong={wrong.try_again_on}
        {...{ readOnly }}
        empty="Never"
        nothing="Never"
        // Nobody tries again on a day that is over.
        days={{ first: today }}
      />
    </>
  );
}
