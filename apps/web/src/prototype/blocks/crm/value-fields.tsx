// PROTOTYPE ONLY. What a deal is worth, in three amounts beside each other: one-off, monthly and for
// how many months, with what they come to.
import { useId } from "react";

import { Input } from "../../ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "../../ui/select";
import type { Money } from "./model";
import { CURRENCIES, currencyIn, euro, price, usedCurrencies } from "./schema";

/** The currency of an amount, out of those the team uses. */
export function CurrencyPick({
  value,
  onChange,
  id,
  size = "default",
  className,
}: {
  value: Money;
  onChange: (value: Money) => void;
  id?: string;
  size?: "sm" | "default";
  className?: string;
}) {
  const now = currencyIn(value);
  const items = [...new Set([...usedCurrencies(), now])].map((one) => ({
    value: one,
    label: one,
    name: CURRENCIES.find((other) => other.id === one)?.name ?? one,
  }));
  return (
    <Select
      items={items}
      value={now}
      onValueChange={(next) => next && onChange(withCurrency(value, next))}
    >
      <SelectTrigger id={id} size={size} aria-label="Currency" className={className}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="end">
        {items.map((one) => (
          <SelectItem key={one.value} value={one.value} title={one.name}>
            {one.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
/** The same amount in another currency, whose rate is not fixed yet. */
export function withCurrency(value: Money, currency: string): Money {
  const { currency: _was, rate: _rate, ...money } = value;
  return currency === usedCurrencies()[0] ? money : { ...money, currency };
}

const PARTS: { key: "once" | "monthly" | "months"; label: string }[] = [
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
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="sr-only">Value</legend>
      <div className="grid grid-cols-2 gap-(--space-3) sm:grid-cols-4">
        {PARTS.map(({ key, label }) => (
          <div key={key} className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
            <label htmlFor={`${id}-${key}`} className="font-medium">
              {label}
            </label>
            <Input
              id={`${id}-${key}`}
              inputMode="numeric"
              autoComplete="off"
              className="tabular-nums"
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
          </div>
        ))}
        <div className="flex min-w-0 flex-col gap-(--space-1-5)">
          <label htmlFor={`${id}-currency`} className="font-medium">
            Currency
          </label>
          <CurrencyPick
            id={`${id}-currency`}
            value={value}
            onChange={onChange}
            className="w-full"
          />
        </div>
      </div>
      {value.monthly > 0 && (
        <p className="pt-(--space-1-5) text-text-2 tabular-nums">
          {price(value)} in total
          {value.once > 0 && `, with ${euro(value.once, currencyIn(value))} one-off`}
        </p>
      )}
    </fieldset>
  );
}
