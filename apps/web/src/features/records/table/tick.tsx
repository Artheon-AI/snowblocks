import type { MouseEvent } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { useSource } from "@/features/records/source";
import { goneFrom } from "@/features/records/way";
import { useOf } from "@/sync/records/use-records";
import type { Ticks } from "./ticks";

/** What gives the keyboard back to the table. */
type Keyboard = { onMouseDown: (event: MouseEvent) => void; onClick: () => void };

/** The box above the others. */
export function TickAll({
  ticks,
  isTicking,
  ...keyboard
}: Keyboard & { ticks: Ticks; isTicking: boolean }) {
  return (
    <div
      role="columnheader"
      aria-colindex={1}
      className="sticky left-0 z-10 grid place-items-center bg-panel pl-2"
    >
      <Checkbox
        tabIndex={-1}
        aria-label="Select all"
        checked={ticks.isAll}
        indeterminate={isTicking && !ticks.isAll}
        {...keyboard}
        onCheckedChange={() => (isTicking ? ticks.clear() : ticks.all())}
      />
    </div>
  );
}

/** The box with which a row is ticked. The keyboard has X for it. */
export function Tick({
  id,
  isTicked,
  isShown,
  toggle,
  ...keyboard
}: Keyboard & {
  id: string;
  isTicked: boolean;
  /** Somebody ticks rows now, so the empty ones show too. */
  isShown: boolean;
  toggle: () => void;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const isGone = useOf(records, id, () => !!goneFrom(records, id));
  return (
    <div
      role="gridcell"
      aria-colindex={1}
      className="sticky left-0 z-10 grid place-items-center bg-panel pl-2 group-hover/row:bg-[linear-gradient(var(--wash-hover),var(--wash-hover))] group-aria-selected/row:bg-[linear-gradient(var(--wash-on),var(--wash-on))]"
    >
      {!isGone && (
        <Checkbox
          tabIndex={-1}
          aria-label={`Select ${name ?? ""}`}
          checked={isTicked}
          onCheckedChange={toggle}
          {...keyboard}
          className={
            isTicked || isShown
              ? ""
              : "opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100"
          }
        />
      )}
    </div>
  );
}
