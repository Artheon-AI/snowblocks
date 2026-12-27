// PROTOTYPE ONLY. A choice between two or three things that all fit on one line of a form.
import type { ReactNode } from "react";

export function Segments<T extends string>({
  legend,
  value,
  onChange,
  options,
}: {
  legend: string;
  value: T;
  onChange: (value: T) => void;
  options: { id: T; name: string; icon?: ReactNode }[];
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-(--space-1-5) font-medium">{legend}</legend>
      <div className="flex rounded-lg bg-(--wash-on) p-0.5">
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={value === option.id}
            onClick={() => onChange(option.id)}
            className="flex min-h-[calc(var(--ctl)-4px)] min-w-0 flex-1 items-center justify-center gap-2 rounded-md px-2 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-checked:bg-card aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-(--sh-card) [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-icon"
          >
            {option.icon}
            <span className="py-1 leading-tight text-balance">{option.name}</span>
          </button>
        ))}
      </div>
    </fieldset>
  );
}
