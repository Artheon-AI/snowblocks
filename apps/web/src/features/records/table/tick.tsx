import { useRef, type MouseEvent } from "react";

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
      className="sticky left-0 z-10 grid place-items-center bg-panel pl-1.5"
    >
      <Checkbox
        tabIndex={-1}
        aria-label="Select every row"
        checked={ticks.isAll}
        indeterminate={isTicking && !ticks.isAll}
        {...keyboard}
        onCheckedChange={() => (ticks.isAll ? ticks.clear() : ticks.all())}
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
  /** With Shift it is a stretch of rows. */
  toggle: (isStretch: boolean) => void;
}) {
  const { records } = useSource();
  const hasShift = useRef(false);
  const name = useOf(records, id, () => records.called(id));
  const isGone = useOf(records, id, () => !!goneFrom(records, id));
  return (
    <div
      role="gridcell"
      aria-colindex={1}
      onPointerDownCapture={(event) => void (hasShift.current = event.shiftKey)}
      className="sticky left-0 z-10 grid place-items-center bg-panel pl-1.5 group-hover/row:bg-[linear-gradient(var(--wash-hover),var(--wash-hover))] group-data-on/row:bg-[linear-gradient(var(--wash-on),var(--wash-on))]"
    >
      {!isGone && (
        <Checkbox
          tabIndex={-1}
          aria-label={`Select ${name ?? ""}`}
          checked={isTicked}
          onCheckedChange={() => toggle(hasShift.current)}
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
