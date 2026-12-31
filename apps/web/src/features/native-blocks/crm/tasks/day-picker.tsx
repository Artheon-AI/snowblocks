import { useState, type ComponentProps } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickDay } from "@/features/records/pick-day";

/** A button that opens the small window for the day of a task. */
export function DayPicker({
  value,
  pick,
  ...trigger
}: {
  /** Empty while there is none. */
  value: string;
  /** Empty for no date. */
  pick: (day: string) => void;
} & Omit<ComponentProps<typeof PopoverTrigger>, "value">) {
  const [isOpen, setOpen] = useState(false);
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger {...trigger} />
      <PopoverContent align="end" aria-label="Due day" className="w-60">
        <PickDay
          label="Due day"
          value={value}
          nothing={value ? "No date" : undefined}
          pick={(day) => {
            setOpen(false);
            pick(day);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
