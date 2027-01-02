import { Plus, Search, X } from "lucide-react";
import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { Alert, field } from "@/components/form-window";
import { Grip, useReorder } from "@/components/reorder";
import { Button } from "@/components/ui/button";
import { Dot } from "@/features/records/value";
import { cn } from "@/lib/utils";
import { LONGEST_NAME, MOST_OPTIONS, optionName } from "@/sync/records/option-name";
import type { Option } from "@/sync/records/types";
import { PickColour } from "./colour";
import { useNext } from "./next";

/** From so many lines on there is a search. */
const SEARCHED = 8;

/** A line of the editor. Its key stays while somebody types in it. */
export type Line = Pick<Option, "id" | "name" | "colour" | "removing"> & { key: string };
/** What the field with a name has wherever it stands. */
export type NameField = {
  "data-line": string;
  "aria-label": string;
  placeholder: string;
  maxLength: number;
  onPaste: (event: ClipboardEvent<HTMLInputElement>) => void;
  /** Enter goes on to the next line. */
  next: () => void;
  /** Backspace in an empty line takes it away. */
  back: () => void;
};

const Name = <One extends Line>({
  of,
  line,
  given,
}: {
  of: (line: One, given: NameField) => ReactNode;
  line: One;
  given: NameField;
}) => of(line, given);

/**
 * The options of any list: their order, their colours and their names, and how many records have
 * each. Enter goes on to a new line, and several pasted lines become one option each. Where it is
 * shown decides when something is saved.
 */
export function OptionsEditor<One extends Line>({
  box,
  lines,
  ends = [],
  label,
  title,
  one,
  addLabel,
  uses,
  hasColours,
  locked = false,
  disabled = false,
  least = 0,
  most = MOST_OPTIONS,
  start,
  nameField,
  more,
  head,
  note,
  leaving,
  place,
  recolour,
  add,
  remove,
}: {
  box: RefObject<HTMLDivElement | null>;
  lines: One[];
  /** These stand below the others and stay there. */
  ends?: One[];
  /** Names the list. */
  label: string;
  /** Stands above it, where nothing else does. */
  title?: string;
  /** What one of them is called, such as "Status". */
  one: string;
  addLabel: string;
  /** How many records have each. Nothing until that is known. */
  uses: Record<string, number> | undefined;
  hasColours: boolean;
  /** They only read it. */
  locked?: boolean;
  /** Nothing can be changed at the moment. */
  disabled?: boolean;
  /** So many always stay. */
  least?: number;
  /** So many there can be. */
  most?: number;
  /** The line to begin with. */
  start?: string | undefined;
  nameField: (line: One, given: NameField) => ReactNode;
  /** What else a line has, behind its name. */
  more?: (line: One) => ReactNode;
  /** The same above all lines. */
  head?: ReactNode;
  /** What stands below a line. */
  note?: (line: One) => ReactNode;
  /** The line that is on its way out. */
  leaving?: string | undefined;
  /** This line stands in its new place now. */
  place: (key: string, order: string[]) => void;
  recolour: (line: One, colour: string) => void;
  /**
   * Adds these at this place. Gives the key of the last one. With `isInstead` the line before that
   * is empty, and the first one can stand there.
   */
  add: (at: number, names: string[], isInstead: boolean) => string;
  remove: (line: One) => void;
}) {
  const searchId = useId();
  const focus = useRef<string | undefined>(start);
  /** The order while somebody drags a line. */
  const [order, setOrder] = useState<string[]>();
  const [said, say] = useState("");
  const [tooMany, setTooMany] = useState<number>();
  /** Those that the search left out when they typed it. What they rename stays in sight. */
  const [search, setSearch] = useState<{ text: string; out: string[] }>({ text: "", out: [] });
  const keys = lines.map(({ key }) => key);
  const isOrder = order?.length === keys.length && order.every((key) => keys.includes(key));
  const all = isOrder ? order.map((key) => lines.find((one) => one.key === key)!) : lines;
  const shown = all.filter(({ key }) => !search.out.includes(key));
  const isSearched = all.length >= SEARCHED || !!search.text;
  const isAll = shown.length === all.length;
  /** One that is on its way out does not count as one that stays. */
  const isLeast = lines.filter(({ removing }) => !removing).length <= least;
  const { onFocus } = useNext(box);
  const arranged = (key: string, to: number) => {
    const now = all.map((one) => one.key);
    return now.toSpliced(now.indexOf(key), 1).toSpliced(to, 0, key);
  };
  const put = (key: string, next: string[]) => {
    if (next.length < 2 || next.join() === keys.join()) return;
    const name = lines.find((one) => one.key === key)?.name.trim() || "This one";
    say(`${name} is ${String(next.indexOf(key) + 1)} of ${String(next.length)}`);
    place(key, next);
  };
  const { list, held, gripOf } = useReorder(
    all.map(({ key }) => key),
    (key, to, isHeld) => (isHeld ? setOrder(arranged(key, to)) : put(key, arranged(key, to))),
    (key, isDone) => {
      if (isDone && isOrder) put(key, order);
      setOrder(undefined);
    },
  );
  useLayoutEffect(() => {
    const line = focus.current;
    const input =
      line !== undefined &&
      box.current?.querySelector<HTMLInputElement>(`[data-line="${CSS.escape(line)}"]`);
    if (!input || input.disabled) return;
    focus.current = undefined;
    input.focus();
    if (line === start) input.select();
    else input.setSelectionRange(input.value.length, input.value.length);
  });

  const find = (text: string) => {
    const wanted = optionName(text);
    const out = all.filter(({ name }) => !optionName(name).includes(wanted));
    setSearch({ text, out: wanted ? out.map(({ key }) => key) : [] });
  };
  /** Adds these after a line, or at the end, if there is room. */
  const addAt = (at: number, names: string[], isInstead = false) => {
    const isFull = all.length + names.length - Number(isInstead) > most;
    setTooMany(isFull ? names.length : undefined);
    if (isFull) return;
    // A new one is nothing that they looked for.
    if (search.text) setSearch({ text: "", out: [] });
    focus.current = add(at, names, isInstead);
  };
  const paste = (event: ClipboardEvent<HTMLInputElement>, line: One) => {
    // A column of a spreadsheet becomes a line for each cell.
    const text = event.clipboardData.getData("text").split(/[\r\n\t]+/);
    const names = text.flatMap((name) => name.trim() || []);
    if (names.length < 2) return;
    event.preventDefault();
    addAt(all.indexOf(line) + 1, names, !event.currentTarget.value.trim());
  };
  const next = (line: One) => {
    const at = all.indexOf(line) + 1;
    const after = all[at];
    if (!after || after.name.trim()) return addAt(at, [""]);
    // The next one is still empty, so it is the one to go on with.
    box.current?.querySelector<HTMLElement>(`[data-line="${CSS.escape(after.key)}"]`)?.focus();
  };
  const back = (line: One) => {
    if (isLeast) return;
    focus.current = all[all.indexOf(line) - 1]?.key;
    remove(line);
  };

  const hasCounts = !!uses && [...lines, ...ends].some(({ id }) => uses[id]);
  const counted = ({ id }: One) => (uses?.[id] ? uses[id].toLocaleString("en") : "");
  // All of them are as wide as the longest, so the fields beside them end at one line.
  const digits = Math.max(...[...lines, ...ends].map((line) => counted(line).length), 0);
  const ofCount = {
    className: "min-w-7 shrink-0 text-right text-xs text-text-3 tabular-nums",
    style: { minWidth: digits > 3 ? `${String(digits)}ch` : undefined },
  };
  const count = (line: One) => hasCounts && <span {...ofCount}>{counted(line)}</span>;
  const row = "flex flex-wrap items-center gap-1 rounded-lg data-[held=true]:bg-(--wash-on)";
  const heading = head && (
    <div aria-hidden className="flex items-center gap-1 pb-1 text-xs text-text-2 max-sm:hidden">
      <span className="flex-1" />
      {head}
      {hasCounts && <span {...ofCount} />}
      {!locked && <span className="w-(--ctl-sm) shrink-0" />}
    </div>
  );
  if (locked)
    return (
      <div className="flex flex-col">
        {heading}
        <ul aria-label={label} className="flex flex-col">
          {[...lines, ...ends].map((line) => (
            <li key={line.key} className="flex min-h-(--line-h) items-center gap-2">
              {hasColours && <Dot option={line} className="size-2" />}
              <span className="min-w-0 flex-1 wrap-anywhere">{line.name}</span>
              {more?.(line)}
              {count(line)}
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <div ref={box} className="flex min-w-0 flex-col" onFocus={onFocus}>
      <p role="status" className="sr-only">
        {said}
      </p>
      {title && <p className="mb-(--space-1-5) font-medium">{title}</p>}
      {isSearched && (
        <div className="surface-field mb-(--space-1-5) flex h-(--ctl) shrink-0 items-center gap-2 rounded-lg px-2 max-sm:h-11">
          <Search aria-hidden className="size-3.5 shrink-0 text-icon" />
          <input
            id={searchId}
            type="search"
            aria-label={`Find in ${label}`}
            placeholder="Find"
            value={search.text}
            disabled={disabled}
            onChange={({ target }) => find(target.value)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return;
              // It stands in a form that Enter would send.
              if (event.key === "Enter") event.preventDefault();
              if (event.key !== "Escape" || !search.text) return;
              event.preventDefault();
              event.stopPropagation();
              find("");
            }}
            className="min-w-0 flex-1 bg-transparent text-base outline-none placeholder:text-text-3 sm:text-[length:inherit] [&::-webkit-search-cancel-button]:hidden"
          />
        </div>
      )}
      {heading}
      <ul ref={list} aria-label={label} className={cn("flex flex-col", more ? "gap-1.5" : "gap-1")}>
        {shown.map((line) => {
          const called = line.name.trim() || "this one";
          if (line.removing)
            return (
              <li key={line.key} className={cn(row, "min-h-(--ctl) text-text-2 max-sm:min-h-11")}>
                {isAll && <span className="w-5 shrink-0 max-sm:w-8" />}
                {hasColours && (
                  <span className="grid size-(--ctl-xs) shrink-0 place-items-center max-sm:w-8">
                    <Dot option={line} className="size-2" />
                  </span>
                )}
                <span className="min-w-0 flex-1 px-2 wrap-anywhere">{line.name}</span>
                <span className="shrink-0 pr-2 text-xs">Being removed</span>
                {count(line)}
              </li>
            );
          return (
            <li
              key={line.key}
              aria-busy={leaving === line.id}
              data-held={held === line.key}
              className={cn(row, "aria-busy:opacity-60", more && "max-sm:pb-(--space-2)")}
            >
              {isAll && <Grip name={called} of={gripOf(line.key)} />}
              {hasColours && (
                <PickColour
                  value={line.colour}
                  label={called}
                  disabled={disabled}
                  pick={(colour) => recolour(line, colour)}
                />
              )}
              <Name
                of={nameField}
                line={line}
                given={{
                  "data-line": line.key,
                  "aria-label": `${one} ${String(all.indexOf(line) + 1)}`,
                  placeholder: "Name",
                  maxLength: LONGEST_NAME,
                  onPaste: (event) => paste(event, line),
                  next: () => next(line),
                  back: () => back(line),
                }}
              />
              {more?.(line)}
              {count(line)}
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                data-remove=""
                aria-label={`Remove ${called}`}
                title={isLeast ? "One has to stay" : "Remove"}
                disabled={disabled || isLeast}
                aria-disabled={leaving !== undefined}
                onClick={() => leaving === undefined && remove(line)}
              >
                <X className="text-icon" />
              </Button>
              {note?.(line)}
            </li>
          );
        })}
      </ul>
      {!shown.length && search.text && (
        <p role="status" className="px-1 py-(--space-2) text-text-2">
          No matches
        </p>
      )}
      {ends.length > 0 && isAll && (
        <ul aria-label="How a deal ends" className="mt-1.5 flex flex-col gap-1.5">
          {ends.map((line) => (
            <li key={line.key} className={row}>
              <span className="w-5 shrink-0 max-sm:w-8" />
              <span className="grid size-(--ctl-xs) shrink-0 place-items-center max-sm:w-8">
                <Dot option={line} className="size-2" />
              </span>
              <Name
                of={nameField}
                line={line}
                given={{
                  "data-line": line.key,
                  "aria-label": `Name of ${line.name}`,
                  placeholder: "Name",
                  maxLength: LONGEST_NAME,
                  onPaste: () => {},
                  next: () => {},
                  back: () => {},
                }}
              />
              {more?.(line)}
              {count(line)}
              <span className="w-(--ctl-sm) shrink-0 max-sm:w-11" />
            </li>
          ))}
        </ul>
      )}
      {tooMany !== undefined && (
        <Alert>
          {tooMany > 1
            ? `These are ${tooMany.toLocaleString("en")} more, and there can be ${String(most)} in all.`
            : `There are ${String(most)}, which is the most. Remove one first.`}
        </Alert>
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        data-add=""
        disabled={disabled}
        className="mt-1 self-start font-normal text-text-2 max-sm:h-11"
        onClick={() => addAt(all.length, [""])}
      >
        <Plus data-icon="inline-start" />
        {addLabel}
      </Button>
    </div>
  );
}

/** The name of an option in a form, which is saved with all of it. */
export function FormName({
  value,
  change,
  next,
  back,
  className,
  ...input
}: NameField & {
  value: string;
  change: (name: string) => void;
  disabled: boolean;
  className?: string;
  "aria-invalid"?: boolean;
  "aria-describedby"?: string | undefined;
  onBlur: () => void;
}) {
  return (
    <input
      {...input}
      autoComplete="off"
      value={value}
      onChange={({ target }) => change(target.value)}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === "Enter" && !event.metaKey && !event.ctrlKey) {
          event.preventDefault();
          if (value.trim()) next();
        } else if (event.key === "Backspace" && !value && !event.repeat) {
          event.preventDefault();
          back();
        }
      }}
      className={cn(field, "w-0 flex-1", className)}
    />
  );
}
