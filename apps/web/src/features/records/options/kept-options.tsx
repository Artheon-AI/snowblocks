import { useEffect, useRef, useState, type ReactNode } from "react";

import { useCounts } from "@/features/records/record-mark";
import { useUndoLast } from "@/features/records/messages";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import type { OptionAct } from "@/sync/records/act";
import { called, MOST_OPTIONS } from "@/sync/records/option-name";
import type { Option, OptionChange, OptionRefused, OptionSays } from "@/sync/records/types";
import { useUses } from "@/sync/records/use-records";
import { OptionsEditor, type Line, type NameField } from "./editor";
import { Kept, type Refused } from "./kept";
import { kindsOf, Leaving, NONE, type Going } from "./leaving";
import { useNext } from "./next";
import { freshRow } from "./rows";
import { whyNot, type ListWords } from "./words";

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

type Numbers = Record<string, number | null>;
/** A line of somebody's own, which is no option yet. */
type Fresh = Line & {
  /** The key of the line that it stands below. Without one it stands at the top. */
  after: string | undefined;
  numbers?: Numbers;
  /** Somebody else removed the option while this person was typing in its line. */
  isGone?: boolean;
  why?: Refused;
};
type Shown = Line & { option?: Option; fresh?: Fresh };

/** The options of a list where each change is saved at once, and is one undo. */
export function KeptOptions({
  options,
  ends = [],
  words,
  locked,
  label,
  one,
  addLabel,
  hasColours = false,
  numbers = [],
  least = 0,
  most = MOST_OPTIONS,
  stays,
  start,
}: {
  options: Option[];
  words: ListWords;
  locked: boolean;
  /** Names the list. */
  label: string;
  /** What one of them is called, such as "Stage". */
  one: string;
  addLabel: string;
  hasColours?: boolean;
  numbers?: NumberOf[];
  /** Snowblocks knows these by what they mean, so only their name changes. */
  ends?: Option[];
  /** So many always stay, and so many there can be. */
  least?: number;
  most?: number;
  /** Why this one cannot be removed, if that is so. */
  stays?: (option: Option) => ReactNode;
  /** The option to begin with. */
  start?: string | undefined;
}) {
  const { records } = useSource();
  const undo = useUndoLast();
  const change = useChanges(words);
  const counts = useCounts();
  const uses = useUses(records, words.places);
  const box = useRef<HTMLDivElement>(null);
  const { nextTo } = useNext(box);
  const [fresh, setFresh] = useState<Fresh[]>([]);
  const [wrong, setWrong] = useState<{ id: string; why: ReactNode }>();
  const [leaving, setLeaving] = useState<string>();
  const [going, setGoing] = useState<Going>();
  /** The options in whose lines something is typed that is not saved. */
  const [typing, setTyping] = useState<string[]>([]);
  const [last, setLast] = useState(options);
  if (JSON.stringify(last) !== JSON.stringify(options)) {
    setLast(options);
    const gone = last.filter(
      ({ id }) => typing.includes(id) && id !== leaving && !options.some((one) => one.id === id),
    );
    const lines = gone.map((option): Fresh => {
      const before = last[last.indexOf(option) - 1];
      return {
        ...{ ...option, key: option.id, id: crypto.randomUUID() },
        ...{ after: before?.id, isGone: true },
      };
    });
    if (lines.length) setFresh((all) => [...all, ...lines]);
  }

  const lines = fresh.reduce<Shown[]>(
    (all, one) => {
      // The page shows it as an option while it is on its way.
      if (all.some(({ id }) => id === one.id)) return all;
      const at = all.findIndex(({ key }) => key === one.after) + 1;
      const isLast = one.after !== undefined && !at;
      return all.toSpliced(isLast ? all.length : at, 0, { ...one, fresh: one });
    },
    options.map((option) => ({ ...option, key: option.id, option })),
  );
  const changeLine = (key: string, says: Partial<Fresh>) =>
    setFresh((all) => all.map((one) => (one.key === key ? { ...one, ...says } : one)));
  const forget = (key: string) => setFresh((all) => all.filter((one) => one.key !== key));

  /** Beside which option a line stands, among those that the server has. */
  const placeOf = (order: Shown[], key: string) => {
    const at = order.findIndex((one) => one.key === key);
    const above = order.slice(0, at).findLast(({ option }) => option);
    const below = order.slice(at + 1).find(({ option }) => option) ?? ends[0];
    if (above) return { below: above.id };
    return below && { above: below.id };
  };
  const place = async (key: string, next: string[]) => {
    const order = next.map((key) => lines.find((one) => one.key === key)!);
    const at = next.indexOf(key);
    const { option } = order[at]!;
    if (!option) return changeLine(key, { after: next[at - 1] });
    const to = placeOf(order, key);
    if (!to) return;
    setWrong(undefined);
    const why = await change(
      { id: option.id, edit: { place: to }, saw: {} },
      { name: option.name, what: "moved" },
    );
    if (why) setWrong({ id: option.id, why: whyNot(why, words) });
  };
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
  const recolour = async ({ key, option }: Shown, colour: string) => {
    if (!option) return changeLine(key, { colour });
    const says = { edit: { colour }, saw: { colour: option.colour } };
    setWrong(undefined);
    const why = await change({ id: option.id, ...says }, { name: option.name, what: "edited" });
    if (why) setWrong({ id: option.id, why: whyNot(why, words) });
  };

  /** Why a line cannot have this name. */
  const check = (id: string, name: string, others: Line[] = [...options, ...ends].map(keyed)) => {
    const same = called(
      others.filter((one) => one.id !== id),
      name,
    );
    if (same) return whyNot({ problem: "option_name_taken" }, words, { name: same.name });
    return name.length > 60 ? whyNot({ problem: "invalid_name" }, words) : undefined;
  };
  /** A line becomes an option. Its text stays there until that is saved. */
  async function save(
    { key, id, colour, numbers }: Fresh,
    name: string,
    order: Shown[],
  ): Promise<Refused> {
    changeLine(key, { name, why: undefined });
    setWrong(undefined);
    const place = placeOf(order, key);
    const why = await change(
      {
        id,
        add: {
          name,
          ...(place && { place }),
          ...(hasColours && { colour }),
          ...(numbers && { numbers }),
        },
      },
      { name, what: "added" },
    );
    if (!why) return void forget(key);
    const refused = { why: () => whyNot(why, words, { name }), isConflict: false };
    changeLine(key, { why: refused });
    return refused;
  }
  function add(at: number, names: string[], isInstead: boolean) {
    const empty = isInstead ? lines[at - 1]?.fresh : undefined;
    const all = lines.filter(({ key }) => key !== empty?.key);
    const more = names.map((name, place): Fresh => {
      const { isNew: _, ...row } = freshRow(options.length + ends.length + fresh.length + place);
      return { ...row, name, after: undefined };
    });
    more.forEach((one, index) => {
      one.after = index ? more[index - 1]!.key : (empty?.after ?? lines[at - 1]?.key);
    });
    const order = all.toSpliced(
      empty ? at - 1 : at,
      0,
      ...more.map((one) => ({ ...one, fresh: one })),
    );
    const taken: Line[] = [...options, ...ends].map(keyed);
    const good: Fresh[] = [];
    for (const one of more) {
      if (!one.name) continue;
      const why = check(one.id, one.name, taken);
      if (why) one.why = { why: () => why, isConflict: false };
      else good.push(one);
      if (!why) taken.push(one);
    }
    setFresh((now) => [...now.filter(({ key }) => key !== empty?.key), ...more]);
    // Each stands below the one before it, which is saved by then.
    good.forEach((one, index) => {
      const before = good.slice(0, index);
      const known = order.map((line) =>
        before.some(({ key }) => key === line.key) ? { ...line, option: line as Option } : line,
      );
      void save(one, one.name, known);
    });
    return more.at(-1)!.key;
  }

  async function remove(option: Option, to?: string) {
    const at = lines.findIndex(({ id }) => id === option.id);
    setWrong(undefined);
    setLeaving(option.id);
    const why = await change(
      { id: option.id, remove: to ? { to } : {} },
      {
        ...{ name: option.name, what: "removed" },
        ...(to === NONE ? { isEmpty: true } : { to: options.find(({ id }) => id === to)?.name }),
      },
    );
    const kinds =
      why?.problem === "option_used"
        ? await kindsOf(records, words, option.id, why.records ?? 0)
        : undefined;
    setLeaving(undefined);
    if (why?.problem === "option_used") return setGoing({ option, at, kinds, ...why });
    if (why && to) return setGoing((now) => now && { ...now, why });
    setGoing(undefined);
    if (why) setWrong({ id: option.id, why: whyNot(why, words, { counts }) });
  }
  const isTyping = (id: string) => (now: boolean) =>
    setTyping((all) =>
      now ? [...all, id] : all.includes(id) ? all.filter((one) => one !== id) : all,
    );

  const nameField = (line: Shown, { next, back, ...given }: NameField) => {
    const { option, fresh } = line;
    const common = {
      ...{ ...given, undo, next },
      value: line.name,
      check: (name: string) => check(line.id, name),
      className: "min-w-0 flex-1 max-sm:min-w-[45%]",
    };
    if (option)
      return (
        <Kept
          {...common}
          // One that always stays has no line that Backspace could take away.
          {...(!ends.includes(option) && { back })}
          typing={isTyping(option.id)}
          keep={(name, saw) => edit(option, { edit: { name }, saw: { name: saw } })}
        />
      );
    return (
      <Kept
        {...common}
        {...{ back, note: fresh!.why, isNew: true, isGone: !!fresh!.isGone }}
        discarded={() => forget(line.key)}
        keep={async (name) => {
          const isGone = !!fresh!.isGone;
          if (isGone) changeLine(line.key, { isGone: false });
          return save(fresh!, name, lines);
        }}
      />
    );
  };
  return (
    <>
      <OptionsEditor
        {...{ box, label, one, addLabel, uses, hasColours, locked, least, most, start, leaving }}
        {...{ nameField, add }}
        lines={lines}
        ends={ends.map(keyed).map((line) => ({ ...line, option: line }))}
        place={(key, order) => void place(key, order)}
        recolour={(line, colour) => void recolour(line, colour)}
        remove={({ key, option }) => {
          if (!option) return forget(key);
          const why = stays?.(option);
          if (why) return setWrong({ id: option.id, why });
          void remove(option);
        }}
        note={({ id }) =>
          wrong?.id === id && (
            <div role="alert" className="order-2 w-full pb-1 text-pretty wrap-anywhere">
              {wrong.why}
            </div>
          )
        }
        {...(numbers.length > 0 && {
          head: numbers.map(({ name, head }) => (
            <span key={name} className="w-19 shrink-0 pl-1">
              {head}
            </span>
          )),
          more: ({ key, option, fresh, name }: Shown) =>
            option && ends.some(({ id }) => id === option.id) ? (
              <span className="w-[calc(--spacing(19)*2+4px)] shrink-0 max-sm:hidden" />
            ) : (
              numbers.map((number) => (
                <NumberField
                  key={number.name}
                  {...{ number, locked, undo }}
                  option={name.trim() || "this one"}
                  value={(option ?? fresh)?.numbers?.[number.name]}
                  disabled={!!fresh?.isGone}
                  keep={(want, saw) => {
                    if (!option) {
                      changeLine(key, { numbers: { ...fresh?.numbers, ...want } });
                      return Promise.resolve(undefined);
                    }
                    return edit(option, { edit: { numbers: want }, saw: { numbers: saw } }, (now) =>
                      now ? `${now}${number.unit === "%" ? "%" : ` ${number.unit}`}` : "none",
                    );
                  }}
                />
              ))
            ),
        })}
      />
      <Leaving
        {...{ going, words }}
        others={options.filter(({ id }) => id !== going?.option.id)}
        canBeEmpty={!least}
        isBusy={leaving !== undefined}
        close={() => setGoing(undefined)}
        remove={(to) => {
          const option = options.find(({ id }) => id === going?.option.id);
          // Somebody else removed it while this asked.
          if (option) void remove(option, to);
          else setGoing(undefined);
        }}
        finalFocus={({ option, at }) => {
          const name = `Remove ${option.name}`;
          const own = box.current?.querySelector<HTMLElement>(`[aria-label="${CSS.escape(name)}"]`);
          return own ?? nextTo(at) ?? true;
        }}
      />
    </>
  );
}
const keyed = (option: Option) => ({ ...option, key: option.id });

function NumberField({
  option,
  value,
  number: { name, label, unit, digits, read, className, inputClass, placeholder },
  locked,
  disabled,
  undo,
  keep,
}: {
  /** What the option is called. */
  option: string;
  value: number | null | undefined;
  number: NumberOf;
  locked: boolean;
  disabled: boolean;
  undo: () => void;
  keep: (want: Numbers, saw: Numbers) => Promise<Refused>;
}) {
  if (locked)
    return (
      <span className="w-19 shrink-0 pl-1 text-text-2 tabular-nums">
        {value == null ? "–" : `${String(value)}${unit === "%" ? "%" : ` ${unit}`}`}
      </span>
    );
  return (
    <Kept
      mode="numeric"
      aria-label={label(option)}
      value={value == null ? "" : String(value)}
      typed={(text) => text.replace(/\D/g, "").slice(0, digits)}
      keep={(text, saw) =>
        keep({ [name]: read(text) }, { [name]: saw === "" ? null : Number(saw) })
      }
      {...{ unit, undo, disabled, ...(placeholder && { placeholder }) }}
      className={cn("w-19 shrink-0 max-sm:order-1 max-sm:w-auto max-sm:flex-1", className)}
      inputClass={cn("text-right tabular-nums", inputClass)}
    />
  );
}
