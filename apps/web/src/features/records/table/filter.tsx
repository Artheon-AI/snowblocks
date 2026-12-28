import { Popover } from "@base-ui/react/popover";
import { ListFilter, X } from "lucide-react";
import { useRef, useState, type RefObject } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { ComboboxList, ComboboxRoot, ComboboxTrigger, type Item } from "@/components/ui/combobox";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { Choice } from "@/features/records/picker";
import { useSource } from "@/features/records/source";
import { Value } from "@/features/records/value";
import { cn } from "@/lib/utils";
import type { Column } from "@/sync/records/types";
import { useShown } from "@/sync/records/use-records";
import {
  around,
  conditionOf,
  firstOf,
  MOST,
  needOf,
  operatorsOf,
  words,
  type Condition,
  type Operator,
} from "./condition";

/** Everything that a list of this kind can be asked about, by the names of its cells. */
function useAskable(kind: string) {
  const { records } = useSource();
  return records.cellsOf(kind).flatMap((name) => {
    const column = records.column({ kind, column: name })!;
    const operators = operatorsOf(records.fields(kind) ?? [], column.asks);
    return operators.length ? [{ name, column, operators }] : [];
  });
}

/** Lists the fields. Whoever chooses one is asked for the value. */
export function FilterButton({
  kind,
  where,
  isOpen,
  setOpen,
  begin,
  buttonRef,
}: {
  kind: string;
  where: Condition[];
  isOpen: boolean;
  setOpen: (is: boolean) => void;
  /** A condition about the field with this name. */
  begin: (field: string) => void;
  buttonRef: RefObject<HTMLButtonElement | null>;
}) {
  const items = useAskable(kind).map(({ column }) => ({ value: column.asks, label: column.label }));
  const hasChosen = useRef(false);
  const isFull = where.length >= MOST;
  return (
    <ComboboxRoot
      items={items}
      value={null}
      autoHighlight
      open={isOpen && !isFull}
      onOpenChange={(open) => {
        if (open) hasChosen.current = false;
        setOpen(open);
      }}
      onValueChange={(next: Item | null) => {
        if (!next) return;
        hasChosen.current = true;
        begin(next.value);
      }}
    >
      <ComboboxTrigger
        ref={buttonRef}
        aria-label="Filter"
        aria-keyshortcuts="/"
        disabled={isFull}
        title={isFull ? `A list has at most ${String(MOST)} conditions` : "Filter  /"}
        className={cn(
          buttonVariants({ variant: "ghost", size: "sm" }),
          "max-sm:size-11 max-sm:px-0",
        )}
      >
        <ListFilter aria-hidden /> <span className="max-sm:hidden">Filter</span>
      </ComboboxTrigger>
      <ComboboxList
        align="start"
        aria-label="Filter"
        search="Filter by"
        // The keyboard goes on to the value.
        finalFocus={() => !hasChosen.current}
      />
    </ComboboxRoot>
  );
}

/** The conditions of a list, each as a sentence. All of them hold. */
export function Conditions({
  kind,
  where,
  begun,
  change,
  end,
  leave,
}: {
  kind: string;
  where: Condition[];
  /** The field that a new one is about, while nobody knows its value yet. */
  begun: string | undefined;
  change: (where: Condition[]) => void;
  /** The new one has a value, or nobody wants it any more. */
  end: () => void;
  /** The last one with the keyboard is gone. */
  leave: () => void;
}) {
  const line = useRef<HTMLUListElement>(null);
  const askable = useAskable(kind);
  const about = (field: string) => askable.find(({ column }) => column.asks === field);
  function remove(at: number) {
    change(where.toSpliced(at, 1));
    setTimeout(() => {
      const left = line.current?.querySelectorAll<HTMLElement>("[data-chip]");
      if (left?.length) left[Math.min(at, left.length - 1)]!.focus();
      else leave();
    });
  }
  if (!where.length && begun === undefined) return null;
  const all = [...where, ...(begun === undefined ? [] : [undefined])];
  return (
    <ul
      ref={line}
      aria-label="Filters"
      className="flex shrink-0 gap-1.5 border-b border-hair px-(--space-4) py-(--space-1-5) max-sm:overflow-x-auto sm:max-h-[30dvh] sm:flex-wrap sm:overflow-y-auto"
    >
      {all.map((condition, at) => {
        const field = condition?.field ?? begun!;
        const found = about(field);
        return (
          <li key={at} className="flex max-w-full min-w-0 shrink-0">
            <Chip
              // It stays the same one when it gets its value, and keeps the keyboard.
              key={field}
              {...{ field, condition }}
              column={found?.column}
              operators={found?.operators ?? []}
              done={(next) => {
                if (next) change(where.toSpliced(at, 1, next));
                if (!condition) end();
              }}
              remove={() => (condition ? remove(at) : end())}
              leave={leave}
            />
          </li>
        );
      })}
    </ul>
  );
}

function Chip({
  field,
  column,
  operators,
  condition,
  done,
  remove,
  leave,
}: {
  field: string;
  /** Missing when the kind has no such field any more. */
  column: Column | undefined;
  operators: Operator[];
  /** Missing while it is new. */
  condition: Condition | undefined;
  /** Closed, with another condition if it says something else now. */
  done: (next?: Condition) => void;
  remove: () => void;
  leave: () => void;
}) {
  const saved = {
    is: condition?.is ?? (operators.length ? firstOf(operators) : "filled"),
    text: condition?.value == null ? "" : String(condition.value as string),
  };
  const [isOpen, setOpen] = useState(!condition);
  const [now, setNow] = useState(saved);
  const [problem, setProblem] = useState<string>();
  const label = column?.label ?? field;
  function close(next?: Condition) {
    setOpen(false);
    setProblem(undefined);
    done(next);
    if (!condition && !next) setTimeout(leave);
  }
  /** Take what stands there. Whoever leaves with something that is no value takes nothing. */
  function finish({ is, text } = now, isLeaving = false) {
    const read = conditionOf(field, column!.is.type, is, text);
    if (read && "problem" in read && !isLeaving) return setProblem(read.problem);
    close(read && "condition" in read ? read.condition : undefined);
  }
  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(open, { reason }) => {
        if (open) {
          setNow(saved);
          return setOpen(!!column);
        }
        if (reason === "escape-key") close();
        else finish(now, true);
      }}
    >
      <span className="flex min-w-0 items-center rounded-lg border border-hair-2 bg-card text-xs shadow-(--sh-card)">
        <Popover.Trigger
          data-chip=""
          onKeyDown={(event) => {
            if (event.key !== "Backspace" && event.key !== "Delete") return;
            event.preventDefault();
            remove();
          }}
          className="flex h-(--ctl-sm) min-w-0 cursor-pointer items-center gap-1 rounded-l-lg pl-2.5 hover:bg-(--card-hover) max-sm:h-11"
        >
          <Sentence {...{ label, column }} {...(condition ? saved : now)} />
        </Popover.Trigger>
        <button
          type="button"
          aria-label={`Remove the filter ${label}`}
          onClick={remove}
          className="grid h-(--ctl-sm) w-7 shrink-0 cursor-pointer place-items-center rounded-r-lg text-icon hover:bg-(--card-hover) hover:text-foreground max-sm:h-11 max-sm:w-11"
        >
          <X aria-hidden className="size-3" />
        </button>
      </span>
      <Popover.Portal>
        <Popover.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
          <Popover.Popup
            aria-label={`Filter by ${label.toLowerCase()}`}
            className="surface-pop w-72 max-w-(--available-width) rounded-xl p-(--space-3) outline-none data-open:pop-in"
          >
            {column && (
              <form
                noValidate
                className="flex flex-col gap-(--space-2)"
                onSubmit={(event) => {
                  event.preventDefault();
                  finish();
                }}
              >
                <Select
                  value={now.is}
                  onValueChange={(is) => {
                    if (!is) return;
                    const isSame = needOf(is) === needOf(now.is);
                    setProblem(undefined);
                    setNow({ is, text: isSame ? now.text : "" });
                  }}
                >
                  <SelectTrigger aria-label={`How to filter by ${label.toLowerCase()}`}>
                    <span className="truncate">
                      {label} {words[now.is]}
                    </span>
                  </SelectTrigger>
                  <SelectContent>
                    {operators.map((is) => (
                      <SelectItem key={is} value={is}>
                        {words[is]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {needOf(now.is) !== "nothing" && (
                  <Asked
                    {...{ column, label, problem }}
                    {...now}
                    write={(text) => {
                      setProblem(undefined);
                      setNow({ ...now, text });
                    }}
                    choose={(text) => finish({ ...now, text })}
                  />
                )}
                {problem && (
                  <p role="alert" className="text-pretty text-destructive">
                    {problem}
                  </p>
                )}
                <Button type="submit" size="sm" className="self-end max-sm:h-11">
                  Done
                </Button>
              </form>
            )}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** What a condition says, such as "Created in the last 30 days". */
function Sentence({
  label,
  column,
  is,
  text,
}: {
  label: string;
  column: Column | undefined;
  is: Operator;
  text: string;
}) {
  const { records } = useSource();
  const [before, after] = around(is, text);
  const [need, isLink] = [needOf(is), column?.is.type === "link"];
  useShown(records, isLink && text ? [text] : []);
  return (
    <>
      <span className="truncate">{label}</span>{" "}
      <span className="shrink-0 text-text-2">{before}</span>{" "}
      {need !== "nothing" && (
        <span className="flex min-w-0 font-medium">
          {!text ? (
            "…"
          ) : need === "days" || !column ? (
            text
          ) : (
            // A moment is asked about by its day.
            <Value is={column.is.type === "moment" ? { type: "date" } : column.is} text={text} />
          )}
        </span>
      )}{" "}
      {after && <span className="shrink-0 text-text-2">{after}</span>}
    </>
  );
}

/** Asks for the value. */
function Asked({
  column: { is: type },
  label,
  is,
  text,
  problem,
  write,
  choose,
}: {
  column: Column;
  label: string;
  is: Operator;
  text: string;
  problem: string | undefined;
  write: (text: string) => void;
  /** One of a list, which is an answer by itself. */
  choose: (text: string) => void;
}) {
  const box =
    "surface-field h-(--ctl) w-full min-w-0 rounded-lg px-2.5 outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive max-sm:h-11";
  if (type.type === "choice" || type.type === "person" || type.type === "link")
    return (
      <Choice
        is={type}
        label={label}
        now={text}
        startsOpen={!text}
        autoFocus
        choose={choose}
        className={box}
      >
        {text ? undefined : <span className="text-text-2">Choose one</span>}
      </Choice>
    );
  const isDays = needOf(is) === "days";
  const isDay = !isDays && (type.type === "date" || type.type === "moment");
  return (
    <span className="flex items-center gap-2">
      <input
        key={isDays ? "days" : "value"}
        autoFocus
        type={isDay ? "date" : "text"}
        inputMode={isDays ? "numeric" : type.type === "number" ? "decimal" : undefined}
        aria-label={isDays ? "How many days" : label}
        aria-invalid={!!problem}
        autoComplete="off"
        value={text}
        onChange={(event) => write(event.target.value)}
        className={box}
      />
      {isDays && <span className="shrink-0 text-text-2">{around(is, text)[1]}</span>}
    </span>
  );
}
