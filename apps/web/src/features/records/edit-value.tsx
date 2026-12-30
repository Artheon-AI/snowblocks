import { useEffect, useId, type ClipboardEvent, type ReactNode } from "react";

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { sayAmount, totalOf, type Money } from "@/lib/amounts";
import { cn } from "@/lib/utils";
import {
  partsIn,
  partsOf,
  readParts,
  worthAt,
  type TypedPart,
  type ValueParts,
} from "@/lib/value-parts";
import { partOfEditor } from "./leaving";
import { refusedMoney } from "./refused";
import { useSource } from "./source";
import { pastedValue } from "./table/clipboard";

type Props = {
  parts: ValueParts;
  change: (parts: ValueParts) => void;
  /** Those that a value can be in. The first one is that of the workspace. */
  currencies: string[];
};

const names = new Intl.DisplayNames("en", { type: "currency" });
/** The currency of a value, out of those of the workspace and the one that it has already. */
export function Currency({
  value,
  choose,
  currencies,
  id,
  className,
}: {
  value: string;
  choose: (currency: string) => void;
  currencies: string[];
  id?: string;
  className: string;
}) {
  const all = [...new Set([...currencies, value])].filter(Boolean);
  return (
    <Select
      items={all.map((value) => ({ value, label: value }))}
      value={value}
      onValueChange={(currency) => currency && choose(currency)}
    >
      <SelectTrigger id={id} aria-label="Currency" className={className}>
        <SelectValue />
      </SelectTrigger>
      {/* It belongs to the cell or the line in which the value is changed. */}
      <SelectContent {...partOfEditor}>
        {all.map((one) => (
          <SelectItem key={one} value={one} title={names.of(one) ?? one}>
            {one}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** What the fields say, what is wrong with them, and what each of the three inputs needs. */
function useParts({ parts, change, currencies }: Props) {
  const read = readParts(parts);
  const value = "value" in read ? read.value : undefined;
  // The one that the value has already can stay, and one that somebody types has to be offered.
  const isOther = !!value?.currency && value.currency !== parts.currency;
  const isUnknown = isOther && !currencies.includes(value.currency!);
  const why = "wrong" in read ? read.why : isUnknown ? value : undefined;
  return {
    value,
    wrong: why && refusedMoney(currencies, why),
    hasMonths: value ? value.monthly !== undefined : !!parts.monthly.trim(),
    input: (part: TypedPart) => ({
      value: parts[part],
      "aria-invalid": "wrong" in read && read.wrong === part,
      autoComplete: "off",
      spellCheck: false,
      inputMode: "decimal" as const,
      placeholder: part === "months" ? "12" : "0",
      onFocus: ({ currentTarget }: { currentTarget: HTMLInputElement }) => currentTarget.select(),
      onChange: ({ target }: { target: HTMLInputElement }) =>
        change({ ...parts, [part]: target.value }),
      onPaste: (event: ClipboardEvent<HTMLInputElement>) => {
        const text = pastedValue(event);
        if (text !== undefined) change(partsIn(text, currencies));
      },
      // "600 a month" goes to its own field, and so does a currency that somebody typed.
      onBlur: () => {
        if (!value || isUnknown) return;
        const next = partsOf(value, currencies);
        if (value.monthly === undefined) next.months = parts.months;
        if (JSON.stringify(next) !== JSON.stringify(parts)) change(next);
      },
    }),
  };
}

/**
 * What one of its currency is worth in that of the workspace. An amount that is saved says so by
 * itself, because one that is closed keeps the rate that it had.
 */
function useRate(
  value: Money | undefined,
  currencies: string[],
  saved: { value: Money; worth: string } | undefined,
) {
  const { rates, askRates } = useSource();
  const currency = value?.currency ?? "";
  const isForeign = !!value && currency !== currencies[0];
  useEffect(() => {
    if (isForeign) askRates();
  }, [isForeign, askRates]);
  if (!isForeign) return undefined;
  const now = rates[currency];
  if (saved?.value.currency !== currency) return now;
  const total = Number(totalOf(saved.value));
  if (!total || (now && Number(worthAt(saved.value, now)) === Number(saved.worth))) return now;
  return (Number(saved.worth) / total).toFixed(6);
}

const field =
  "surface-field min-w-0 rounded-lg px-2.5 tabular-nums outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive disabled:opacity-45 max-sm:h-11 max-sm:text-base";

/**
 * The four fields of a value, below each other, with what they come to. For something that opens
 * at a cell or at a line.
 */
export function EditValue({
  saved,
  done,
  ...props
}: Props & {
  /** What the record says and is worth, if it is known. */
  saved?: { value: Money; worth: string } | undefined;
  /** Enter in one of the fields, unless something there cannot be read. */
  done: () => void;
}) {
  const id = useId();
  const { parts, currencies } = props;
  const { value, wrong, hasMonths, input } = useParts(props);
  const rate = useRate(value, currencies, saved);
  const startsMonthly = !!parts.monthly;
  const line = (part: TypedPart, label: string, startsHere = false) => (
    <label className="flex items-center justify-between gap-3">
      <span className="text-text-2">{label}</span>
      <input
        // The one that matters most has the keyboard when it opens.
        autoFocus={startsHere}
        {...input(part)}
        aria-describedby={wrong ? `${id}-wrong` : undefined}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (!wrong) done();
        }}
        className={cn(field, "h-(--ctl-sm) w-28 text-right")}
      />
    </label>
  );
  return (
    <div className="flex flex-col gap-2">
      {line("once", "One-off", !startsMonthly)}
      {line("monthly", "Monthly", startsMonthly)}
      {hasMonths && line("months", "For months")}
      <div className="flex items-center justify-between gap-3">
        <span className="text-text-2">Currency</span>
        <Currency
          {...{ currencies }}
          value={parts.currency}
          choose={(currency) => props.change({ ...parts, currency })}
          className="w-28"
        />
      </div>
      <Sum>
        {wrong ? (
          <p id={`${id}-wrong`} role="alert" className="text-pretty text-destructive">
            {wrong}
          </p>
        ) : (
          <p className="flex justify-between gap-3 font-medium">
            <span>Value</span>
            <span className="tabular-nums">
              {value ? sayAmount(totalOf(value), value.currency) : "None"}
            </span>
          </p>
        )}
        {value && value.currency !== currencies[0] && !wrong && (
          <p className="flex justify-between gap-3 text-text-2 tabular-nums">
            <span>{rate ? `At ${String(Number(Number(rate).toPrecision(4)))}` : "No rate"}</span>
            {rate && sayAmount(worthAt(value, rate), currencies[0])}
          </p>
        )}
      </Sum>
    </div>
  );
}
const Sum = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col gap-2 border-t border-hair pt-2">{children}</div>
);

/** The same beside each other, for a form. What they come to stands below in words. */
export function ValueFields({
  readOnly = false,
  refused,
  ...props
}: Props & {
  readOnly?: boolean;
  /** Why it was not saved. */
  refused?: string | undefined;
}) {
  const id = useId();
  const { value, wrong = refused, hasMonths, input } = useParts(props);
  const all = [
    ["once", "One-off"],
    ["monthly", "Monthly"],
    ["months", "Months"],
  ] as const;
  const isMonthly = value?.monthly !== undefined;
  return (
    <fieldset className="flex min-w-0 flex-col">
      <legend className="sr-only">Value</legend>
      <div className="grid grid-cols-2 gap-(--space-3) sm:grid-cols-4">
        {all.map(([part, label]) => (
          <div key={part} className="flex min-w-0 flex-col gap-(--space-1-5)">
            <label htmlFor={`${id}-${part}`} className="font-medium">
              {label}
            </label>
            <input
              id={`${id}-${part}`}
              name={part}
              {...input(part)}
              readOnly={readOnly}
              disabled={part === "months" && !hasMonths}
              aria-describedby={wrong ? `${id}-wrong` : undefined}
              className={cn(field, "h-(--ctl) w-full")}
            />
          </div>
        ))}
        <div className="flex min-w-0 flex-col gap-(--space-1-5)">
          <label htmlFor={`${id}-currency`} className="font-medium">
            Currency
          </label>
          <Currency
            currencies={props.currencies}
            value={props.parts.currency}
            choose={(currency) => props.change({ ...props.parts, currency })}
            id={`${id}-currency`}
            className="h-(--ctl) w-full min-w-0"
          />
        </div>
      </div>
      {wrong ? (
        <p id={`${id}-wrong`} role="alert" className="pt-(--space-1-5) text-destructive">
          {wrong}
        </p>
      ) : (
        isMonthly && (
          <p className="pt-(--space-1-5) text-text-2 tabular-nums">
            {sayAmount(totalOf(value), value.currency)} in total
            {!!Number(value.once) && `, with ${sayAmount(value.once!, value.currency)} one-off`}
          </p>
        )
      )}
    </fieldset>
  );
}
