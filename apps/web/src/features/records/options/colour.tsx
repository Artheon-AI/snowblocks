import { useState } from "react";

import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Dot } from "@/features/records/value";

/** Those that somebody chooses from. Some options that come with a workspace have two more. */
export const colours = ["slate", "blue", "violet", "amber", "teal", "green", "red"];
/** What people read for each. */
export const colourNames: Record<string, string> = {
  ...{ slate: "Grey", blue: "Blue", violet: "Violet", amber: "Amber", teal: "Teal" },
  ...{ green: "Green", red: "Red", orange: "Orange", pink: "Pink" },
};

export function PickColour({
  value,
  label,
  disabled = false,
  pick,
}: {
  value: string;
  label: string;
  disabled?: boolean;
  pick: (colour: string) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        aria-label={`Colour of ${label}: ${colourNames[value] ?? value}`}
        title="Colour"
        className="grid size-(--ctl-xs) shrink-0 cursor-pointer place-items-center rounded-md hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) max-sm:h-11 max-sm:w-8"
      >
        <Dot option={{ colour: value }} className="size-2" />
      </PopoverTrigger>
      <PopoverContent aria-label={`Colour of ${label}`} className="w-auto flex-row gap-0.5 p-1">
        {colours.map((colour) => (
          <button
            key={colour}
            type="button"
            aria-label={colourNames[colour]}
            title={colourNames[colour]}
            aria-pressed={colour === value}
            onClick={() => {
              setOpen(false);
              if (colour !== value) pick(colour);
            }}
            className="grid size-7 cursor-pointer place-items-center rounded-md hover:bg-(--wash-on) aria-pressed:bg-(--wash-press) max-sm:size-11"
          >
            <Dot option={{ colour }} className="size-2.5" />
          </button>
        ))}
      </PopoverContent>
    </Popover>
  );
}
