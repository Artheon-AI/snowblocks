import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type SubmitEvent,
} from "react";

import type { Item } from "@/components/ui/combobox";
import { Button } from "@/components/ui/button";
import { useCrm } from "@/features/native-blocks/crm/around";
import { asked } from "@/features/native-blocks/crm/draft";
import { useLine } from "@/features/native-blocks/crm/lines";
import { empty, type Draft } from "@/features/native-blocks/crm/making";
import { NotAdded } from "@/features/native-blocks/crm/not-added";
import { Currency } from "@/features/records/edit-value";
import { refusedMoney } from "@/features/records/refused";
import { useOffer } from "@/features/records/picker";
import { NewMark, RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { pastedValue } from "@/features/records/table/clipboard";
import { sayAmount, sayMoney, totalOf, typeMoney } from "@/lib/amounts";
import { cn } from "@/lib/utils";
import { newName, newText } from "@/sync/records/newcomers";
import type { Field, FieldType, Option } from "@/sync/records/types";
import { useOpenForm } from "@/sync/unsaved";
import { amountOf } from "./deal-draft";
import { Twins } from "./twins";
import { useDealDraft } from "./use-deal-draft";

const field =
  "h-(--ctl-sm) w-full min-w-0 rounded-md bg-(--wash) px-2 outline-none placeholder:text-text-3 focus:bg-popover focus:outline-2 focus:-outline-offset-1 focus:outline-ring focus:outline-solid aria-invalid:outline-2 aria-invalid:-outline-offset-1 aria-invalid:outline-destructive aria-invalid:outline-solid max-sm:h-11 max-sm:text-base";

/** What somebody typed in the form, to change it and send it again. */
export type Typed = { draft: Draft; value: string; currency: string | undefined };

/**
 * A new deal at the top of its column: with whom, what about and how much, each in one line. After
 * Enter it is ready for the next one, while the last one is on its way. More opens the window with
 * what is typed so far. The board holds what is typed, because somebody can go on in another column,
 * or a colleague removes the one they are in.
 */
export function QuickDeal({
  stage,
  start,
  typed: before,
  keep,
  close,
  added,
}: {
  stage: Option;
  /** What a new one starts with here, such as what the filters ask for. */
  start: Partial<Draft>;
  /** What they typed before in another column. It is asked for once, when the form opens. */
  typed: () => (Typed & { text: string }) | undefined;
  /** Nothing if there is nothing to lose. */
  keep: (typed: (Typed & { text: string }) | undefined) => void;
  close: () => void;
  added: (id: string) => void;
}) {
  const { records } = useSource();
  const { add: openWindow } = useCrm();
  const { sent, save } = useLine("deal");
  const its = { ...start, stage: stage.id };
  const [typed] = useState(before);
  const { draft, change, setDraft, typeOf, called, withContacts } = useDealDraft({
    ...(typed?.draft ?? its),
    stage: stage.id,
  });
  const [text, setText] = useState(typed?.text ?? "");
  const [value, setValue] = useState(typed?.value ?? "");
  const [currency, setCurrency] = useState(typed?.currency);
  /** They pressed Add with an amount that is none. */
  const [isRefused, setRefused] = useState(false);
  const id = useId();
  const box = useRef<HTMLFormElement>(null);
  useOpenForm(true);
  const hasTyped = !!(text || called || draft.about || value);
  useEffect(
    () => keep(hasTyped ? { draft, text, value, currency } : undefined),
    [keep, hasTyped, draft, text, value, currency],
  );
  useEffect(() => {
    box.current?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, []);
  // Before the next key can be pressed, or that key would be a shortcut of the page.
  const next = useRef<"who" | "about" | "value" | undefined>(
    typed?.draft.company || typed?.draft.contacts.length ? "about" : "who",
  );
  useLayoutEffect(() => {
    if (!next.current) return;
    box.current
      ?.querySelector<HTMLElement>(`[name="${next.current}"]`)
      ?.focus({ preventScroll: true });
    next.current = undefined;
  });

  const money = typeOf("value");
  const currencies = money?.type === "money" ? money.currencies : [];
  const amount = amountOf(value, currency, currencies);
  const whom = draft.company || draft.contacts[0];
  const now: Draft = { ...draft, value: amount.text };

  function choose(patch: Partial<Draft>) {
    change(patch);
    setText("");
    next.current = "about";
  }
  function submit(event: SubmitEvent) {
    event.preventDefault();
    if (!whom || !money) return;
    if (amount.refused) {
      setRefused(true);
      return box.current?.querySelector<HTMLElement>("[name=value]")?.focus();
    }
    const one = { kind: "deal", id: crypto.randomUUID(), add: asked("deal", now, records) };
    const who = called || "Somebody";
    const form: Typed = { draft, value, currency };
    void save({
      ...{ operation: crypto.randomUUID(), called: who, one, form },
      ...{ says: `${who} is on the board`, text: "" },
    });
    added(one.id);
    clear({ ...empty, ...its });
  }
  function clear(draft: Draft, { value = "", currency }: Partial<Typed> = {}) {
    setDraft(draft);
    setValue(value);
    setCurrency(currency);
    setRefused(false);
    setText("");
    next.current = "who";
  }

  return (
    <form
      ref={box}
      aria-label={`New deal in ${stage.name}`}
      onSubmit={submit}
      onKeyDown={(event) => {
        // The keys of the board are not for it.
        event.stopPropagation();
        if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
        event.preventDefault();
        close();
      }}
      className="flex pop-in flex-col gap-1.5 rounded-lg border border-hair-3 bg-card p-(--space-2) shadow-(--sh-card)"
    >
      <NotAdded
        kind="deal"
        isNarrow
        isFree={!whom && !text}
        change={({ form }) => {
          const typed = form as Typed;
          // It goes where they are now.
          clear({ ...typed.draft, stage: stage.id }, typed);
          next.current = "about";
        }}
      />
      {whom ? (
        <Whom
          {...{ whom }}
          kind={draft.company ? "company" : "contact"}
          name={called || "No name"}
          drop={() => {
            change({ company: undefined, contacts: [] });
            next.current = "who";
          }}
        />
      ) : (
        <FindWhom
          {...{ text, setText, choose, withContacts }}
          company={typeOf("company")}
          contact={typeOf("contacts")}
        />
      )}
      <Twins {...draft} />
      {whom && (
        <>
          <input
            name="about"
            aria-label="What it is about"
            placeholder="What about? Pilot, 25 seats"
            autoComplete="off"
            value={draft.about}
            onChange={(event) => change({ about: event.target.value })}
            className={field}
          />
          <div className="flex gap-1.5">
            <input
              name="value"
              aria-label="Value"
              aria-invalid={!!amount.refused}
              aria-describedby={isRefused && amount.refused ? `${id}-value` : undefined}
              placeholder="Value: 18,000 or 600 a month"
              autoComplete="off"
              value={value}
              onChange={(event) => {
                setValue(event.target.value);
                setRefused(false);
              }}
              onPaste={(event) => {
                const copied = pastedValue(event);
                if (copied === undefined) return;
                setValue(copied);
                setRefused(false);
              }}
              className={cn(field, "flex-1 tabular-nums")}
            />
            <Currency
              value={amount.currency}
              {...{ currencies }}
              choose={(chosen) => {
                setCurrency(chosen);
                // Another one chosen here takes the place of what was typed.
                const { money } = amountOf(value, undefined, [amount.currency]);
                if (!money || amountOf(value, chosen, currencies).currency === chosen) return;
                const { currency: _, ...bare } = money;
                setValue(typeMoney(bare));
              }}
              className="min-w-0 shrink-0"
            />
          </div>
          {isRefused && amount.refused ? (
            <p id={`${id}-value`} role="alert" className="px-2 text-xs text-destructive">
              {refusedMoney(currencies, amount.refused)}
            </p>
          ) : (
            amount.money?.monthly !== undefined && (
              <p className="px-2 text-xs text-text-2 tabular-nums">
                {sayAmount(totalOf(amount.money), amount.currency)}, {sayMoney(amount.money)}
              </p>
            )
          )}
        </>
      )}
      <div className="flex items-center gap-1">
        <Button type="submit" size="sm" className="max-sm:h-11" disabled={!whom}>
          Add
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="font-normal text-foreground max-sm:h-11"
          onClick={close}
        >
          Cancel
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="ml-auto font-normal text-text-2 max-sm:h-11"
          onClick={() => {
            close();
            // Whoever typed a name and chose nobody means a company of that name.
            const company = whom || !text.trim() ? {} : { company: newText(text.trim()) };
            openWindow?.("deal", { ...now, ...company });
          }}
        >
          More
        </Button>
      </div>
      <p role="status" className="sr-only">
        {sent.some(({ problem }) => !problem) && "Saving…"}
      </p>
    </form>
  );
}

/** Whom the deal is with, once somebody chose them. */
function Whom({
  whom,
  kind,
  name,
  drop,
}: {
  whom: string;
  kind: string;
  name: string;
  drop: () => void;
}) {
  const isNew = newName(whom) !== undefined;
  return (
    <div className="flex h-(--ctl-sm) items-center gap-1.5 pl-1 max-sm:h-11">
      {isNew ? <NewMark {...{ kind }} /> : <RecordMark {...{ kind, name }} />}
      <span className="min-w-0 truncate font-medium">{name}</span>
      {isNew && <span className="shrink-0 text-text-3">New</span>}
      <Button
        type="button"
        variant="tool"
        size="icon-xs"
        aria-label={`Not ${name}`}
        className="ml-auto shrink-0"
        onClick={drop}
      >
        <X aria-hidden />
      </Button>
    </div>
  );
}

/** So many are offered. */
const MOST = 4;
/** Whether every word that somebody typed begins a word of the name. */
function begins(name: string, text: string) {
  const plain = (it: string) => it.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  const all = plain(name).split(/[\s,&-]+/);
  return plain(text)
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => all.some((part) => part.startsWith(word)));
}
const nobody: string[] = [];
const isNew = ({ value }: Item) => newName(value) !== undefined;

/** Finds a company or a contact by the beginnings of their names, or offers a new company. */
function FindWhom({
  text,
  setText,
  company,
  contact,
  choose,
  withContacts,
}: {
  text: string;
  setText: (text: string) => void;
  /** The fields that lead there. Nothing until they are known. */
  company: Field | undefined;
  contact: Field | undefined;
  choose: (patch: Partial<Draft>) => void;
  withContacts: ReturnType<typeof useDealDraft>["withContacts"];
}) {
  const id = useId();
  const isAsked = !!text.trim();
  const unknown = (kind: string): FieldType => ({ type: "link", kind }) as FieldType;
  const [links] = useState(() => ({ company: unknown("company"), contact: unknown("contact") }));
  const companies = useOffer(company ?? links.company, text, nobody, isAsked, "");
  const contacts = useOffer(contact ?? links.contact, text, nobody, isAsked, "");
  const aCompany = (item: Item) => ({
    item,
    // A column has no room for where a company is.
    note: undefined,
    says: { company: item.value, contacts: [] },
  });
  const found = [
    ...companies.items.map(aCompany),
    ...contacts.items.map((item) => ({
      item,
      note: item.note,
      says: withContacts([item.value], { company: undefined }),
    })),
  ].filter(({ item }) => !isNew(item) && begins(item.label, text));
  // It is offered once both answered and nobody is called exactly like this.
  const newOne = contacts.items.some(isNew) && companies.items.find(isNew);
  const shown = isAsked ? [...found.slice(0, MOST), ...(newOne ? [aCompany(newOne)] : [])] : [];
  const [at, setAt] = useState(0);
  const chosen = shown[Math.min(at, shown.length - 1)];
  /** They pressed Enter before there was an answer, and mean the first one that comes. */
  const waits = useRef(false);
  useEffect(() => {
    if (!waits.current || !chosen) return;
    waits.current = false;
    choose(chosen.says);
  });
  const status = isAsked && !shown.length ? (companies.status ?? contacts.status) : undefined;

  function onKeyDown(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (by && shown.length) {
      event.preventDefault();
      setAt((Math.min(at, shown.length - 1) + by + shown.length) % shown.length);
    }
    if (event.key === "Enter") event.preventDefault();
    if (event.key !== "Enter" && (event.key !== "Tab" || event.shiftKey)) return;
    if (chosen) {
      event.preventDefault();
      choose(chosen.says);
    } else if (isAsked && event.key === "Enter") waits.current = true;
  }
  return (
    <>
      <input
        name="who"
        role="combobox"
        aria-label="Company or contact"
        aria-expanded={shown.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={chosen && `${id}-${chosen.item.value}`}
        aria-autocomplete="list"
        placeholder="Company or contact"
        autoComplete="off"
        spellCheck={false}
        value={text}
        onChange={(event) => {
          waits.current = false;
          setText(event.target.value);
          setAt(0);
        }}
        {...{ onKeyDown }}
        className={field}
      />
      {shown.length > 0 && (
        <ul role="listbox" id={`${id}-list`} aria-label="Company or contact">
          {shown.map(({ item, note, says }, index) => (
            <li
              key={item.value}
              id={`${id}-${item.value}`}
              role="option"
              aria-selected={item === chosen?.item}
              onPointerMove={() => setAt(index)}
              // The keyboard stays in the field until they chose.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(says)}
              className="flex h-(--ctl-sm) w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-1 aria-selected:bg-(--wash-on) max-sm:h-11"
            >
              <span className="grid size-5 shrink-0 place-items-center text-icon [&>svg]:size-3.5">
                {item.mark}
              </span>
              <span className="min-w-0 truncate">{item.label}</span>
              {note && <span className="min-w-0 truncate text-text-3">{note}</span>}
            </li>
          ))}
        </ul>
      )}
      {status && (
        <p role="status" className="px-2 text-xs text-text-3">
          {status}
        </p>
      )}
    </>
  );
}
