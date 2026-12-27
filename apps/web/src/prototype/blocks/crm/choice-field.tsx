// PROTOTYPE ONLY. One of a few choices in a window, all of them in view.
import { useId } from "react";

import { cn } from "@/lib/utils";

import type { Choice } from "./pickers";

export function ChoiceField({
  label,
  choices,
  value,
  onChange,
  error,
}: {
  label: string;
  choices: Choice[];
  value: string;
  onChange: (id: string) => void;
  error?: string | false | undefined;
}) {
  const id = useId();
  return (
    <fieldset className="flex min-w-0 flex-col" aria-describedby={error ? `${id}-help` : undefined}>
      <legend className="mb-(--space-1-5) font-medium">{label}</legend>
      <div className="flex flex-wrap gap-1.5">
        {choices.map((choice) => (
          <label
            key={choice.id}
            className={cn(
              "flex h-(--ctl-sm) cursor-pointer items-center rounded-lg border border-hair-2 px-2.5 text-text-2 hover:bg-(--wash-hover) hover:text-foreground has-checked:border-foreground has-checked:bg-(--wash-on) has-checked:font-medium has-checked:text-foreground has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-ring has-focus-visible:outline-solid max-sm:h-11",
              error && "border-destructive",
            )}
          >
            <input
              type="radio"
              name={id}
              className="sr-only"
              checked={value === choice.id}
              onChange={() => onChange(choice.id)}
            />
            {choice.name}
          </label>
        ))}
      </div>
      {error && (
        <p id={`${id}-help`} role="alert" className="pt-(--space-1-5) text-destructive">
          {error}
        </p>
      )}
    </fieldset>
  );
}
