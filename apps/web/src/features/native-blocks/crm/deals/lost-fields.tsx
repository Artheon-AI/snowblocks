import { offered } from "@/sync/records/columns";
import { Chips, DayField } from "@/features/native-blocks/crm/fields";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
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
  const today = useToday(useSource().zone);
  const reasons = is?.type === "choice" ? offered(is.options) : [];
  return (
    <>
      <Chips
        name="lost_because"
        label="Reason"
        choices={reasons}
        value={draft.lost_because}
        change={(reason) => change({ lost_because: reason })}
        wrong={wrong.lost_because}
        {...{ readOnly }}
      />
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
