import type { components } from "@snowblocks/api-client";
import { Dialog } from "@base-ui/react/dialog";
import { RotateCcw, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";

import { Alert, field, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Combobox } from "@/components/ui/combobox";
import { Scrim } from "@/components/window";
import { useUndoLast } from "@/features/records/messages";
import type { TeamProps } from "@/features/team/types";
import { choices, currencyName, Unit, type Save } from "@/features/workspace/units";
import type { Problem } from "@/lib/api";
import { shortDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import { useChangeSettings, useCrmSettings } from "@/features/native-blocks/crm/settings-query";
import { Kept, type Refused } from "@/features/records/options/kept";
import { useNext } from "@/features/records/options/next";
import { deals } from "./why";

type Other = components["schemas"]["OtherCurrency"];
const NONE = "none";
const DAILY = "daily";
/** How a change says what a currency has now. */
const saysOf = (other: Other | undefined) =>
  !other ? NONE : other.typed ? (other.rate ?? DAILY) : DAILY;
/** One that was worked out has more digits than anybody reads. */
const short = (rate: string) =>
  rate.length <= 8
    ? rate
    : Number(rate).toLocaleString("en", { maximumSignificantDigits: 5, useGrouping: false });
const typed = (text: string) => text.replaceAll(",", ".").replace(/[^\d.]/g, "");

/** The bank answers within seconds, or not at all today. */
const PATIENCE = 20_000;

function whyNot(problem: Problem) {
  switch (problem) {
    case "invalid_rate":
      return "Type what one of it is worth, such as 1.153.";
    case "currency_limit":
      return "There are 20 other currencies, which is the most. Remove one first.";
    case "currency_used":
      return "Open deals use it, and the bank has no rate for it.";
    case "settings_changed":
      return "Somebody changed this meanwhile. Check it and try again.";
    case "forbidden":
      return "Only the Owner and Admins can change this.";
    default:
      return "Could not confirm that this is saved. Try again.";
  }
}

/** The currency in which everything is added up, and the others that a deal can be in. */
export function Currencies({ people, locked }: { people: TeamProps; locked: boolean }) {
  const { client, actor, workspace, signedOut } = people;
  const id = useId();
  const box = useRef<HTMLUListElement>(null);
  const { onFocus } = useNext(box);
  const undo = useUndoLast();
  const { data, refetch } = useCrmSettings(people);
  const { send, changed } = useChangeSettings(people);
  /** What was asked for, until the instance has it. */
  const [sent, setSent] = useState<Record<string, string>>({});
  const [wrong, setWrong] = useState<Problem>();
  /** The currency that waits for its first rate. */
  const [waits, setWaits] = useState<string>();
  /** What was asked stays until its window has closed. */
  const [asked, setAsked] = useState<{
    at: number;
    isOpen: boolean;
    to: string;
    finish: (rate: string) => Finished;
  }>();
  const close = () => setAsked((last) => last && { ...last, isOpen: false });
  const [isFinishing, setFinishing] = useState(false);
  const others = (data?.currencies ?? []).filter(({ currency }) => sent[currency] !== NONE);
  const own = workspace.currency;

  const isWaiting =
    !!data?.asks_bank && others.some((one) => one.currency === waits && !one.typed && !one.rate);
  useEffect(() => {
    if (!isWaiting) return;
    const often = setInterval(() => void refetch(), 1500);
    const end = setTimeout(() => setWaits(undefined), PATIENCE);
    return () => {
      clearInterval(often);
      clearTimeout(end);
    };
  }, [isWaiting, refetch]);

  async function set(currency: string, from: string, to: string) {
    if (sent[currency] !== undefined) return undefined;
    setWrong(undefined);
    setSent((all) => ({ ...all, [currency]: to }));
    const why = await send({ currency: { currency, from, to } });
    setSent((all) => Object.fromEntries(Object.entries(all).filter(([one]) => one !== currency)));
    if (why) return why;
    if (to === DAILY) setWaits(currency);
    changed("the currencies", () => send({ currency: { currency, from: to, to: from } }));
    return undefined;
  }
  /** Where no field says why it stays. */
  const press = async (currency: string, from: string, to: string) =>
    setWrong(await set(currency, from, to));

  /** With the currency of the workspace, typed rates change too. All of them come back. */
  async function change(to: string, save: Save) {
    const before = data?.currencies;
    const done = () =>
      changed("the currency", async () => {
        const why = await save(true);
        if (why || !before) return why;
        const { data: now } = await refetch();
        if (!now) return "unknown";
        const all = new Set([...before, ...now.currencies].map(({ currency }) => currency));
        for (const currency of all) {
          const [from, back] = [now.currencies, before].map((list) =>
            saysOf(list.find((one) => one.currency === currency)),
          ) as [string, string];
          const why = from !== back && (await send({ currency: { currency, from, to: back } }));
          // A deal can use it since. Then it stays, and nothing is lost.
          if (why && why !== "currency_used") return why;
        }
        return undefined;
      });
    const why = await save();
    if (!why) done();
    if (why !== "no_rate") return why;
    setAsked((last) => ({
      ...{ at: (last?.at ?? 0) + 1, isOpen: true },
      to,
      async finish(rate) {
        const from = saysOf(before?.find(({ currency }) => currency === to));
        setFinishing(true);
        const why = (await send({ currency: { currency: to, from, to: rate } })) ?? (await save());
        setFinishing(false);
        if (!why) done();
        return why;
      },
    }));
    return undefined;
  }

  const taken = new Set([own, ...others.map(({ currency }) => currency)]);
  return (
    <section aria-labelledby={id} className="flex flex-col gap-(--space-3)">
      <h2 id={id} className="type-title w-fit text-lg">
        Currencies
      </h2>
      <div className="surface-card divide-y divide-hair rounded-xl px-(--space-4)">
        <dl>
          <Unit
            setting="currency"
            {...{ client, actor, signedOut, workspace }}
            around={change}
            isDisabled={locked}
          />
        </dl>
        {(others.length > 0 || (data && !locked)) && (
          <ul
            ref={box}
            aria-label="Other currencies"
            className="divide-y divide-hair"
            onFocus={onFocus}
          >
            {others.map((other) => (
              <Line
                key={other.currency}
                {...{ other, own, locked, undo }}
                now={sent[other.currency] ?? saysOf(other)}
                isWaiting={isWaiting && waits === other.currency}
                set={(from, to) => set(other.currency, from, to)}
                press={(to) => void press(other.currency, saysOf(other), to)}
              />
            ))}
            {data && !locked && (
              <li className={row}>
                <span id={`${id}-add`} className="min-w-0 flex-1">
                  Another currency
                </span>
                <Combobox
                  data-add=""
                  aria-labelledby={`${id}-add`}
                  aria-busy={Object.keys(sent).length > 0}
                  items={choices.currency.filter(({ value }) => !taken.has(value))}
                  value=""
                  placeholder="Add"
                  search="Search currencies"
                  readOnly={false}
                  choose={(currency) => void press(currency, NONE, DAILY)}
                />
              </li>
            )}
          </ul>
        )}
      </div>
      {wrong && <Alert>{whyNot(wrong)}</Alert>}
      <Dialog.Root
        open={!!asked?.isOpen}
        disablePointerDismissal
        onOpenChange={(open) => !open && !isFinishing && close()}
      >
        <Dialog.Portal>
          <Scrim />
          {asked && (
            <FirstRate
              key={asked.at}
              {...{ own, close }}
              to={asked.to}
              finish={asked.finish}
              isBusy={isFinishing}
            />
          )}
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
const row =
  "flex min-h-(--item-h) flex-wrap items-center justify-between gap-x-2 gap-y-(--space-2) py-(--space-2-5)";

function Line({
  other: { currency, rate, typed: isTyped, day, old, used },
  own,
  now,
  locked,
  isWaiting,
  undo,
  set,
  press,
}: {
  other: Other;
  own: string;
  /** What is saved, or on its way. */
  now: string;
  locked: boolean;
  isWaiting: boolean;
  undo: () => void;
  set: (from: string, to: string) => Promise<Problem | undefined>;
  press: (to: string) => void;
}) {
  const name = currencyName(currency);
  const isDaily = now === DAILY;
  const daily = isTyped ? undefined : rate;
  const source = !isDaily
    ? "Typed by hand"
    : !daily
      ? isWaiting
        ? "Asking for the rate…"
        : "No rate"
      : old && day
        ? `Rate of ${shortDay(day)}`
        : "Today’s rate";
  async function keep(to: string, from: string): Promise<Refused> {
    const why = await set(from, to);
    return (
      why && {
        why: (saved) =>
          why === "settings_changed"
            ? `Somebody changed this to ${saved === DAILY ? "the rate of the day" : short(saved)}`
            : whyNot(why),
        isConflict: why === "settings_changed",
      }
    );
  }
  return (
    <li className={row}>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="wrap-anywhere">
          {name} ({currency})
        </span>
        <span className="text-xs text-pretty text-text-2">
          {source}
          {used && `, ${deals(used).replace("deal", "open deal")} use${used === 1 ? "s" : ""} it`}
        </span>
      </span>
      {!locked && !isDaily && !used && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Use the rate of the day for ${currency}`}
          title="Use the rate of the day"
          onClick={() => press(DAILY)}
        >
          <RotateCcw />
        </Button>
      )}
      <Kept
        value={now}
        show={(saved) => (saved === DAILY ? (daily ? short(daily) : "") : short(saved))}
        {...{ keep, typed, undo }}
        mode="decimal"
        aria-label={`What one ${currency} is worth in ${own}`}
        disabled={locked}
        className="w-22 shrink-0"
        inputClass="text-right tabular-nums"
      />
      <span className="w-8 shrink-0 text-text-2">{own}</span>
      {!locked && (
        <Button
          variant="ghost"
          size="icon-sm"
          data-remove=""
          className="-ml-2"
          aria-label={`Remove ${name}`}
          title="Remove"
          disabled={!!used}
          onClick={() => press(NONE)}
        >
          <X className="text-icon" />
        </Button>
      )}
    </li>
  );
}

type Finished = Promise<Problem | undefined>;
/** What was saved in the old currency has to be worth something in the new one. */
function FirstRate({
  to,
  own,
  isBusy,
  finish,
  close,
}: {
  to: string;
  own: string;
  isBusy: boolean;
  finish: (rate: string) => Finished;
  close: () => void;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState<Problem>();
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (isBusy) return;
    setWrong(undefined);
    const why = text ? await finish(text) : "invalid_rate";
    if (!why) return close();
    setWrong(why);
    input.current?.focus();
  }
  return (
    <FormWindow
      title={`What is one ${currencyName(to)} worth?`}
      description="Nobody knows a rate for it yet. With one, every sum can be added up in it."
      initialFocus={input}
    >
      <form className="flex flex-col gap-(--space-4)" onSubmit={(event) => void submit(event)}>
        <div className="flex items-center gap-2">
          <label htmlFor={id} className="flex-1">
            1 {to} in {own}
          </label>
          <input
            ref={input}
            id={id}
            inputMode="decimal"
            autoComplete="off"
            className={cn(field, "w-28 text-right text-base tabular-nums outline-none md:text-sm")}
            aria-invalid={!!wrong}
            {...(wrong && { "aria-describedby": `${id}-wrong` })}
            readOnly={isBusy}
            value={text}
            onChange={({ target }) => setText(typed(target.value))}
          />
        </div>
        {wrong && (
          <div id={`${id}-wrong`}>
            <Alert>{whyNot(wrong)}</Alert>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={isBusy}
            onClick={close}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={isBusy}
            focusableWhenDisabled
          >
            {isBusy ? "Changing…" : "Change currency"}
          </Button>
        </div>
      </form>
    </FormWindow>
  );
}
