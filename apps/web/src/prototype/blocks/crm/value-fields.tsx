// PROTOTYPE ONLY. What a deal is worth, in three amounts beside each other: one-off, monthly and for
// how many months, with what they come to.
import { useId } from "react";

import { cn } from "@/lib/utils";

import { Input } from "../../ui/input";
import type { Money } from "./model";
import { euro, sign, total } from "./schema";

const PARTS: { key: keyof Money; label: string }[] = [
  { key: "once", label: "One-off" },
  { key: "monthly", label: "Monthly" },
  { key: "months", label: "Months" },
];

export function MoneyFields({
  value,
  onChange,
}: {
  value: Money;
  onChange: (value: Money) => void;
}) {
  const id = useId();
  const worth = total(value);
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="sr-only">Value</legend>
      <div className="flex gap-(--space-3)">
        {PARTS.map(({ key, label }) => (
          <div key={key} className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
            <label htmlFor={`${id}-${key}`} className="font-medium">
              {label}
            </label>
            <span className="relative flex">
              {key !== "months" && (
                <span className="pointer-events-none absolute inset-y-0 left-2.5 flex items-center text-text-3">
                  {sign()}
                </span>
              )}
              <Input
                id={`${id}-${key}`}
                inputMode="numeric"
                autoComplete="off"
                className={cn("tabular-nums", key !== "months" && "pl-6")}
                disabled={key === "months" && value.monthly === 0}
                value={value[key] === 0 ? "" : value[key].toLocaleString("en-GB")}
                placeholder="0"
                onFocus={(event) => event.currentTarget.select()}
                onChange={(event) =>
                  onChange({
                    ...value,
                    [key]: Number(event.target.value.replace(/\D/g, "").slice(0, 9)) || 0,
                  })
                }
              />
            </span>
          </div>
        ))}
      </div>
      {value.monthly > 0 && (
        <p className="pt-(--space-1-5) text-text-2 tabular-nums">
          {euro(worth)} in total{value.once > 0 && `, with ${euro(value.once)} one-off`}
        </p>
      )}
    </fieldset>
  );
}
