import { Plus, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { Alert } from "@/components/form-window";
import { Grip, useReorder } from "@/components/reorder";
import { Button } from "@/components/ui/button";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { Dot } from "@/features/records/value";
import { cn } from "@/lib/utils";
import type { OptionAct } from "@/sync/records/act";
import type { Option, OptionChange, OptionRefused, OptionSays } from "@/sync/records/types";
import { colours, PickColour } from "@/features/records/option-colour";
import { Kept, type Refused } from "./kept";
import { Leaving, type Going } from "./leaving";
import { useNext } from "./next";
import { whyNot, type ListWords } from "./why";

/** A number that each option of a list has, in a field behind its name. */
export type NumberOf = {
  name: string;
  /** Over the column. */
  head: string;
  label: (option: string) => string;
  unit: string;
  /** How many digits somebody can type. */
  digits: number;
  /** What an answer in digits is taken for. Null says that there is none. */
  read: (typed: string) => number | null;
  /** Where it stands on a phone, below the name. */
  className: string;
  inputClass: string;
  placeholder?: string;
};

type WithoutList<Change> = Change extends unknown ? Omit<Change, "list"> : never;
/** Changes one option after the other, and says at its line why one was not saved. */
function useChanges(words: ListWords) {
  const { records } = useSource();
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => void (isShown.current = false);
  }, []);
  /** Gives why it was not saved, unless a message says that. */
  return async (
    change: WithoutList<OptionChange>,
    act: Omit<OptionAct, "refused">,
  ): Promise<OptionRefused | undefined> => {
    let why: OptionRefused | undefined;
    await records.changeOption({ ...change, list: words.list } as OptionChange, {
      ...act,
      refused(refused) {
        // The line of one that is gone goes as well, and with it what it would say.
        if (!isShown.current || refused.problem === "option_unknown") return false;
        why = refused;
        return true;
      },
    }).done;
    return why;
  };
}

/** The options of a list as lines: a name, an order, and what else its options have. */
export function Options({
  options,
  words,
  locked,
  label,
  nameOf,
  newName,
  addLabel,
  hasColours = false,
  numbers = [],
  ends = [],
  least = 0,
  start,
}: {
  options: Option[];
  words: ListWords;
  locked: boolean;
  /** Names the list. */
  label: string;
  /** What the field with the name is called. */
  nameOf: string;
  newName: string;
  addLabel: string;
  hasColours?: boolean;
  numbers?: NumberOf[];
  /** Snowblocks knows these by what they mean, so only their name changes. */
  ends?: Option[];
  /** So many always stay. */
  least?: number;
  /** The option to begin with. */
  start?: string | undefined;
}) {
  const undo = useUndoLast();
  const change = useChanges(words);
  const box = useRef<HTMLDivElement>(null);
  const focus = useRef<string | undefined>(start);
  /** The order while somebody drags a line. */
  const [order, setOrder] = useState<string[]>();
  const [said, say] = useState("");
  const [wrong, setWrong] = useState<{ id?: string; why: OptionRefused }>();
  const [leaving, setLeaving] = useState<string>();
  const [going, setGoing] = useState<Going>();
  const ids = options.map(({ id }) => id);
  const isOrder = order?.length === ids.length && order.every((id) => ids.includes(id));
  const shown = isOrder ? order.map((id) => options.find((one) => one.id === id)!) : options;
  const arranged = (id: string, to: number) => {
    const now = shown.map((one) => one.id);
    return now.toSpliced(now.indexOf(id), 1).toSpliced(to, 0, id);
  };
  const put = async (id: string, next: string[]) => {
    const [at, one] = [next.indexOf(id), options.find((one) => one.id === id)!];
    if (next.length < 2 || next.join() === ids.join()) return;
    const place = at ? { below: next[at - 1]! } : { above: next[1]! };
    say(`${one.name} is ${String(at + 1)} of ${String(next.length)}`);
    setWrong(undefined);
    const why = await change({ id, edit: { place }, saw: {} }, { name: one.name, what: "moved" });
    if (why) setWrong({ id, why });
  };
  const lines = useReorder(
    shown.map(({ id }) => id),
    (id, to, isHeld) => (isHeld ? setOrder(arranged(id, to)) : void put(id, arranged(id, to))),
    (id, isDone) => {
      if (isDone && isOrder) void put(id, order);
      setOrder(undefined);
    },
  );
  useLayoutEffect(() => {
    const line = focus.current;
    const input =
      line && box.current?.querySelector<HTMLInputElement>(`[data-line="${CSS.escape(line)}"]`);
    if (!input || input.disabled) return;
    focus.current = undefined;
    input.focus();
    input.select();
  });

  const edit = async (
    option: Option,
    { edit, saw }: { edit: OptionSays; saw: OptionSays },
    now: (value: string) => string = (value) => value,
  ): Promise<Refused> => {
    setWrong(undefined);
    const why = await change(
      { id: option.id, edit, saw },
      { name: edit.name ?? option.name, what: "edited" },
    );
    return (
      why && {
        why: (value) => whyNot(why, words, { name: edit.name, now: now(value) }),
        isConflict: why.problem === "option_changed",
      }
    );
  };
  const pick = async (option: Option, colour: string) => {
    const says = { edit: { colour }, saw: { colour: option.colour } };
    const why = await change({ id: option.id, ...says }, { name: option.name, what: "edited" });
    if (why) setWrong({ id: option.id, why });
  };
  const add = () => {
    const taken = [...options, ...ends].map(({ name }) => name.toLowerCase());
    let name = newName;
    for (let number = 2; taken.includes(name.toLowerCase()); number++)
      name = `${newName} ${String(number)}`;
    const id = crypto.randomUUID();
    const [last, first] = [options.at(-1), ends[0]];
    const place = last ? { below: last.id } : first && { above: first.id };
    const colour = hasColours && colours[options.length % 5];
    focus.current = id;
    setWrong(undefined);
    void change(
      { id, add: { name, ...(place && { place }), ...(colour && { colour }) } },
      { name, what: "added" },
    ).then((why) => why && setWrong({ why }));
  };
  async function remove(option: Option, to?: Option) {
    const at = shown.indexOf(option);
    setWrong(undefined);
    setLeaving(option.id);
    const why = await change(
      { id: option.id, remove: to ? { to: to.id } : {} },
      { name: option.name, what: "removed", to: to?.name },
    );
    setLeaving(undefined);
    if (why?.problem === "option_used") return setGoing({ option, at, ...why });
    if (why && to) return setGoing((now) => now && { ...now, why });
    setGoing(undefined);
    if (why) setWrong({ id: option.id, why });
  }
  const { nextTo, onFocus } = useNext(box);

  const nameField = (option: Option, label: string) => ({
    value: option.name,
    "aria-label": label,
    disabled: locked,
    maxLength: 60,
    undo,
    keep: (name: string, saw: string) => edit(option, { edit: { name }, saw: { name: saw } }),
    className: "min-w-0 flex-1 max-sm:min-w-[55%]",
  });
  const line = "flex flex-wrap items-center gap-1.5 rounded-lg data-[held=true]:bg-(--wash-on)";
  return (
    <div ref={box} className="flex flex-col" onFocus={onFocus}>
      <p role="status" className="sr-only">
        {said}
      </p>
      <ul
        ref={lines.list}
        aria-label={label}
        className={cn(
          "flex flex-col gap-1.5",
          numbers.length ? "max-sm:pt-(--space-3)" : "pt-(--space-3)",
        )}
      >
        {shown.map((option) => (
          <li
            key={option.id}
            aria-busy={leaving === option.id}
            className={cn(line, "aria-busy:opacity-60", numbers.length && "max-sm:pb-(--space-2)")}
            data-held={lines.held === option.id}
          >
            {!locked && <Grip name={option.name} of={lines.gripOf(option.id)} />}
            {hasColours &&
              (locked ? (
                <Mark option={option} />
              ) : (
                <PickColour
                  value={option.colour}
                  label={option.name}
                  pick={(colour) => void pick(option, colour)}
                />
              ))}
            <Kept {...nameField(option, nameOf)} data-line={option.id} />
            {numbers.map((number) => (
              <NumberField
                key={number.name}
                {...{ option, number, locked, undo }}
                keep={(want, saw) =>
                  edit(option, { edit: { numbers: want }, saw: { numbers: saw } }, (now) =>
                    now ? `${now}${number.unit === "%" ? "%" : ` ${number.unit}`}` : "none",
                  )
                }
              />
            ))}
            <Button
              variant="ghost"
              size="icon-sm"
              data-remove=""
              aria-label={`Remove ${option.name}`}
              title="Remove"
              disabled={locked || shown.length <= least}
              aria-disabled={leaving !== undefined}
              onClick={() => leaving === undefined && void remove(option)}
            >
              <X className="text-icon" />
            </Button>
            {wrong?.id === option.id && (
              <div className="order-2 w-full pb-1">
                <Alert>{whyNot(wrong.why, words)}</Alert>
              </div>
            )}
          </li>
        ))}
      </ul>
      {ends.length > 0 && (
        <ul aria-label="How a deal ends" className="mt-1.5 flex flex-col gap-1.5">
          {ends.map((option) => (
            <li key={option.id} className={line}>
              {!locked && <span className="w-5 shrink-0 max-sm:w-8" />}
              <Mark option={option} />
              <Kept {...nameField(option, `Name of ${option.name}`)} />
              <span className="w-[calc(--spacing(19)*2+6px)] shrink-0 max-sm:hidden" />
              <span className="w-(--ctl-sm) shrink-0 max-sm:w-11" />
            </li>
          ))}
        </ul>
      )}
      {!locked && (
        <Button
          variant="ghost"
          size="sm"
          data-add=""
          className="mt-1.5 self-start font-normal text-text-2 max-sm:h-11"
          onClick={add}
        >
          <Plus data-icon="inline-start" />
          {addLabel}
        </Button>
      )}
      {wrong && !wrong.id && <Alert>{whyNot(wrong.why, words)}</Alert>}
      <Leaving
        {...{ going, words }}
        others={options.filter(({ id }) => id !== going?.option.id)}
        isBusy={leaving !== undefined}
        close={() => setGoing(undefined)}
        remove={(to) => going && void remove(going.option, to)}
        finalFocus={({ option, at }) => {
          const name = `Remove ${option.name}`;
          const own = box.current?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`);
          return own ?? nextTo(at) ?? true;
        }}
      />
    </div>
  );
}

/** The colour of an option that nobody changes here. */
const Mark = ({ option }: { option: Option }) => (
  <span className="grid size-(--ctl-xs) shrink-0 place-items-center max-sm:w-8">
    <Dot option={option} className="size-2" />
  </span>
);

function NumberField({
  option,
  number: { name, label, unit, digits, read, className, inputClass, placeholder },
  locked,
  undo,
  keep,
}: {
  option: Option;
  number: NumberOf;
  locked: boolean;
  undo: () => void;
  keep: (
    want: Record<string, number | null>,
    saw: Record<string, number | null>,
  ) => Promise<Refused>;
}) {
  const value = option.numbers?.[name];
  return (
    <Kept
      mode="numeric"
      aria-label={label(option.name)}
      value={value === undefined ? "" : String(value)}
      typed={(text) => text.replace(/\D/g, "").slice(0, digits)}
      keep={(text, saw) =>
        keep({ [name]: read(text) }, { [name]: saw === "" ? null : Number(saw) })
      }
      disabled={locked}
      {...{ unit, undo, ...(placeholder && { placeholder }) }}
      className={cn("w-19 shrink-0 max-sm:order-1 max-sm:w-auto max-sm:flex-1", className)}
      inputClass={cn("text-right tabular-nums", inputClass)}
    />
  );
}
