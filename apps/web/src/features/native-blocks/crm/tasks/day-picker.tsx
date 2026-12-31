import { useState, type ComponentProps } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { PickDay } from "@/features/records/pick-day";

/** A button that opens the small window for the day of a task. */
export function DayPicker({
  value,
  pick,
  nothing = value ? "No date" : undefined,
  align = "end",
  ...trigger
}: {
  /** Empty while there is none. */
  value: string;
  /** Empty for no date. */
  pick: (day: string) => void;
  /** What taking the day away is called, where that can be done. */
  nothing?: string | undefined;
  align?: "start" | "end";
} & Omit<ComponentProps<typeof PopoverTrigger>, "value">) {
  const [isOpen, setOpen] = useState(false);
  return (
    <Popover open={isOpen} onOpenChange={setOpen}>
      <PopoverTrigger {...trigger} />
      <PopoverContent {...{ align }} aria-label="Due day" className="w-60">
        <PickDay
          label="Due day"
          value={value}
          {...{ nothing }}
          pick={(day) => {
            setOpen(false);
            pick(day);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
