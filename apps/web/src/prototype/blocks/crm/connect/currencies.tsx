// PROTOTYPE ONLY. The currencies of the CRM: the one everything is added up in, and the others the
// team uses, each with the rate of the day until somebody types another.
import { RotateCcw, X } from "lucide-react";
import { useState } from "react";

import { List, Pick, Section, SettingRow } from "../../../pages/settings-parts";
import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { setCurrencies, setCurrency, useCrm } from "../model";
import { CURRENCIES, currencyOf, dailyRate, rateOf } from "../schema";

export function CurrencySection({ locked }: { locked: boolean }) {
  const { all } = useCrm().config;
  const base = currencyOf(all);
  const others = all.currencies ?? [];
  const free = CURRENCIES.filter(
    ({ id }) => id !== base && !others.some((other) => other.id === id),
  );
  const nameOf = (id: string) => CURRENCIES.find((one) => one.id === id)?.name ?? id;
  /** Without a rate it is that of the day again. */
  const rated = (id: string, rate?: number) =>
    setCurrencies(
      others.map((one) => (one.id === id ? { id, ...(rate === undefined ? {} : { rate }) } : one)),
    );
  return (
    <Section title="Currencies">
      <List>
        <SettingRow id="crm-currency" label="Workspace currency">
          <Pick
            id="crm-currency"
            value={base}
            disabled={locked}
            onChange={setCurrency}
            options={CURRENCIES.map(({ id, name }) => ({ value: id, label: `${name} (${id})` }))}
          />
        </SettingRow>
        {others.map(({ id, rate }) => (
          <SettingRow
            key={id}
            id={`crm-rate-${id}`}
            label={`${nameOf(id)} (${id})`}
            description={rate === undefined ? "Today’s rate" : "Typed by hand"}
            inline
          >
            {!locked && rate !== undefined && (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Use the rate of the day for ${id}`}
                title="Use the rate of the day"
                onClick={() => rated(id)}
              >
                <RotateCcw />
              </Button>
            )}
            <Rate
              key={rateOf(all, id)}
              id={`crm-rate-${id}`}
              value={rateOf(all, id)}
              disabled={locked}
              onChange={(next) => rated(id, next === dailyRate(id, base) ? undefined : next)}
            />
            <span className="w-8 text-text-2">{base}</span>
            {!locked && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="-ml-2"
                aria-label={`Remove ${nameOf(id)}`}
                title="Remove"
                onClick={() => setCurrencies(others.filter((one) => one.id !== id))}
              >
                <X />
              </Button>
            )}
          </SettingRow>
        ))}
        {!locked && free.length > 0 && (
          <SettingRow id="crm-currency-add" label="Another currency">
            <Pick
              id="crm-currency-add"
              value=""
              onChange={(id) => id && setCurrencies([...others, { id }])}
              options={[
                { value: "", label: "Add" },
                ...free.map(({ id, name }) => ({ value: id, label: `${name} (${id})` })),
              ]}
            />
          </SettingRow>
        )}
      </List>
    </Section>
  );
}

function Rate({
  id,
  value,
  disabled,
  onChange,
}: {
  id: string;
  value: number;
  disabled: boolean;
  onChange: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const keep = () => {
    const next = Number(text.replace(",", "."));
    if (next > 0 && next !== value) onChange(next);
    else setText(String(value));
  };
  return (
    <Input
      id={id}
      inputMode="decimal"
      disabled={disabled}
      className="w-22 text-right tabular-nums"
      value={text}
      onChange={(event) => setText(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={keep}
      onKeyDown={(event) => event.key === "Enter" && keep()}
    />
  );
}
