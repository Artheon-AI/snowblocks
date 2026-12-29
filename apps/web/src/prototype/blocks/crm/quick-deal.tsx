// PROTOTYPE ONLY. A new deal at the top of its column: who, what and how much, each one line, with
// Enter at the end. More opens the window with what is typed so far.
import { Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { openRecord } from "../../nav";
import { Button } from "../../ui/button";
import { openWindow, told } from "./actions";
import type { Row } from "./derive";
import { recordIn, stageOf, type Data, type Rec, type Value } from "./model";
import { isRef, nameIn, useNewDeal } from "./new-deal";
import { moneyInWords, readMoney } from "./money";
import { NO_MONEY, currencySaid, ourCurrency, price, total } from "./schema";
import { CurrencyPick, withCurrency } from "./value-fields";
import { useWho, whoMark } from "./who-field";

const FIELD =
  "h-(--ctl-sm) w-full min-w-0 rounded-md bg-(--wash) px-2 outline-none placeholder:text-text-3 focus:bg-popover focus:outline-2 focus:-outline-offset-1 focus:outline-ring focus:outline-solid max-sm:h-11";

/** "Already open: pilot, Proposal, €18,000". It opens beside, so that what is typed here stays. */
export function Twins({ data, deals }: { data: Data; deals: Rec[] }) {
  if (deals.length === 0) return null;
  return (
    <ul aria-label="Already open" className="flex flex-col gap-0.5">
      {deals.slice(0, 3).map((deal) => (
        <li key={deal.ref}>
          <button
            type="button"
            onClick={() => openRecord(deal.ref, { beside: true })}
            className="flex w-full flex-col rounded-md border border-hair-2 px-2 py-1.5 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="text-xs text-text-2">Already open</span>
            <span className="flex min-w-0 gap-2">
              <span className="min-w-0 flex-1 truncate">{deal.name}</span>
              <span className="shrink-0 text-text-2">
                {[
                  stageOf(data, deal.values.stage)?.name,
                  total(deal.values.value) ? price(deal.values.value) : "",
                ]
                  .filter(Boolean)
                  .join(", ")}
              </span>
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function QuickDeal({
  stage,
  values,
  close,
  onAdded,
}: {
  stage: string;
  values: Record<string, Value>;
  close: () => void;
  onAdded?: (row: Row["key"]) => void;
}) {
  const { data, draft, change, who, twins, save } = useNewDeal({ values: { ...values, stage } });
  const [text, setText] = useState("");
  const [value, setValue] = useState("");
  const [at, setAt] = useState(0);
  const [missing, setMissing] = useState(false);
  const box = useRef<HTMLFormElement>(null);
  const companies = useWho("company");
  const contacts = useWho("person");
  const [currency, setCurrency] = useState<string>();
  const read = readMoney(value);
  // What is typed with the amount counts before what is chosen beside it.
  const said = read?.currency ?? currency;
  const money = read && said ? withCurrency(read, said) : read;
  const shown = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return [];
    const fits = (name: string) =>
      words.every((word) =>
        name
          .toLowerCase()
          .split(/[\s,&-]+/)
          .some((part) => part.startsWith(word)),
      );
    const found = [
      ...companies.filter((one) => fits(one.name)),
      ...contacts.filter((one) => fits(one.name)),
    ].slice(0, 4);
    const exact = found.some((one) => one.name.toLowerCase() === text.trim().toLowerCase());
    return exact ? found : [...found, { id: "new", name: text.trim(), mark: undefined, note: "" }];
  }, [text, companies, contacts]);
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  // Before the next key can be pressed, or that key would be a shortcut of the page.
  const next = useRef<string | null>("who");
  useLayoutEffect(() => {
    if (!next.current) return;
    box.current
      ?.querySelector<HTMLInputElement>(`[data-field=${next.current}]`)
      ?.focus({ preventScroll: true });
    next.current = null;
  });
  const focus = (field: string) => {
    next.current = field;
  };
  const choose = (index = at) => {
    const one = shown[index];
    if (!one) return false;
    if (one.id.startsWith("person:")) {
      const company = recordIn(data, one.id)?.values.company;
      change({
        contacts: [one.id],
        company: typeof company === "string" ? company : undefined,
      });
    } else change({ company: one.id === "new" ? one.name : one.id, contacts: [] });
    setMissing(false);
    setText("");
    setAt(0);
    focus("about");
    return true;
  };
  const add = () => {
    if (!who) return setMissing(true);
    if (value.trim() && !money)
      return box.current?.querySelector<HTMLInputElement>("[data-field=value]")?.focus();
    const { ref, commit } = save();
    told(`${nameIn(data, draft.company) || who} is on the board`, commit);
    onAdded?.(ref);
    // Ready for the next one.
    change({
      company: undefined,
      contacts: [],
      about: "",
      values: { ...draft.values, value: null },
    });
    setValue("");
    focus("who");
  };
  return (
    <form
      ref={box}
      aria-label={`New deal in ${stageOf(data, stage)?.name ?? ""}`}
      onSubmit={(event) => {
        event.preventDefault();
        add();
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Escape") close();
      }}
      className="pop-in flex flex-col gap-1.5 rounded-lg border border-hair-3 bg-card p-(--space-2) text-sm shadow-(--sh-card)"
    >
      {who ? (
        <div className="flex h-(--ctl-sm) items-center gap-1.5 pl-1">
          {whoMark(
            data,
            draft.company ?? draft.contacts[0] ?? "",
            draft.company ? "company" : "person",
          )}
          <span className="min-w-0 truncate font-medium">{who}</span>
          {!isRef(draft.company ?? draft.contacts[0] ?? "") && (
            <span className="text-text-3">New</span>
          )}
          <button
            type="button"
            aria-label={`Not ${who}`}
            onClick={() => {
              change({ company: undefined, contacts: [] });
              focus("who");
            }}
            className="ml-auto grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3.5" />
          </button>
        </div>
      ) : (
        <>
          <input
            data-field="who"
            role="combobox"
            aria-expanded={shown.length > 0}
            aria-label="Company or contact"
            aria-invalid={missing || undefined}
            placeholder="Company or contact"
            autoComplete="off"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
              setAt(0);
              setMissing(false);
            }}
            onKeyDown={(event) => {
              const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
              if (by) {
                event.preventDefault();
                setAt((at + by + shown.length) % Math.max(1, shown.length));
              }
              if ((event.key === "Enter" || event.key === "Tab") && shown.length > 0) {
                event.preventDefault();
                choose();
              }
            }}
            className={cn(
              FIELD,
              "aria-invalid:outline-2 aria-invalid:outline-destructive aria-invalid:outline-solid",
            )}
          />
          {shown.length > 0 && (
            <ul role="listbox" aria-label="Company or contact">
              {shown.map((one, index) => (
                <li key={one.id} role="option" aria-selected={index === at}>
                  <button
                    type="button"
                    tabIndex={-1}
                    onPointerEnter={() => setAt(index)}
                    onClick={() => choose(index)}
                    className={cn(
                      "flex h-(--ctl-sm) w-full min-w-0 items-center gap-1.5 rounded-md px-1 text-left max-sm:h-11",
                      index === at && "bg-(--wash-on)",
                    )}
                  >
                    {one.mark ?? (
                      <span className="grid size-5 shrink-0 place-items-center text-icon">
                        <Plus className="size-3.5" />
                      </span>
                    )}
                    <span className="min-w-0 truncate">
                      {one.id === "new" ? `New company “${one.name}”` : one.name}
                    </span>
                    {one.note && <span className="min-w-0 truncate text-text-3">{one.note}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      <Twins data={data} deals={twins} />
      {who && (
        <>
          <input
            data-field="about"
            aria-label="What it is about"
            placeholder="What about? Pilot, 25 seats"
            autoComplete="off"
            value={draft.about}
            onChange={(event) => change({ about: event.target.value })}
            className={FIELD}
          />
          <div className="flex gap-1.5">
            <input
              data-field="value"
              aria-label="Value"
              aria-invalid={(value.trim() !== "" && !money) || undefined}
              placeholder="Value: 18,000 or 600 a month"
              autoComplete="off"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                const typed = readMoney(event.target.value);
                const its = typed?.currency ?? currency;
                change({
                  values: {
                    ...draft.values,
                    value: typed ? (its ? withCurrency(typed, its) : typed) : null,
                  },
                });
              }}
              className={cn(FIELD, "flex-1 tabular-nums")}
            />
            <CurrencyPick
              size="sm"
              className="shrink-0 max-sm:h-11"
              value={money ?? withCurrency(NO_MONEY, currency ?? ourCurrency())}
              onChange={(next) => {
                const its = next.currency ?? ourCurrency();
                setCurrency(its);
                // Another one chosen here replaces what was typed.
                const { rest } = currencySaid(value);
                setValue(rest);
                const typed = readMoney(rest);
                change({
                  values: { ...draft.values, value: typed ? withCurrency(typed, its) : null },
                });
              }}
            />
          </div>
          {money && money.monthly > 0 && (
            <p className="px-2 text-xs text-text-2 tabular-nums">
              {price(money)}, {moneyInWords(money)}
            </p>
          )}
        </>
      )}
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" disabled={!who}>
          Add
        </Button>
        <Button type="button" variant="ghost" size="sm" className="font-normal" onClick={close}>
          Cancel
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto font-normal text-text-2"
          onClick={() => {
            close();
            openWindow("new-deal", {
              name: draft.about,
              values: {
                ...draft.values,
                ...(draft.company
                  ? { company: draft.company }
                  : text.trim()
                    ? { company: text.trim() }
                    : {}),
                contacts: draft.contacts,
              },
            });
          }}
        >
          More
        </Button>
      </div>
    </form>
  );
}
