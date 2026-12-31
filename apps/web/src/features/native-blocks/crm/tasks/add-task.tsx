import { CalendarDays, Plus, X } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  useImperativeHandle,
} from "react";

import { NotAdded } from "@/features/native-blocks/crm/not-added";
import { useLine } from "@/features/native-blocks/crm/lines";
import { AddOne } from "@/features/records/about";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { dayLabel, wholeDay, type Day } from "@/lib/days";
import { isComposing } from "@/lib/keys";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { Sent } from "@/sync/records/lines";
import type { Adding, Named } from "@/sync/records/types";
import { useFields, useOf, useShown } from "@/sync/records/use-records";
import { DayPicker } from "./day-picker";
import { readLine } from "./line";
import { recordNamed, useRecordIn } from "./names";

/** What somebody chose beside the words of the line, which counts more than they do. */
type Chosen = {
  /** The day on which they began to type. "Tomorrow" is the one after it, also past midnight. */
  on: Day;
  /** Null is nothing at all, whatever the words say. */
  record?: Named | null;
  day?: Day | null;
};

/** What a line says, with what was chosen by hand. */
function readWith(text: string, { on, day }: Chosen) {
  const read = readLine(text, on);
  // A day that is not wanted stays in the words.
  if (day === null) return { ...read, title: text.trim(), day: undefined };
  return { ...read, day: day ?? read.day };
}

const chip =
  "flex h-(--ctl-xs) min-w-0 shrink-0 items-center gap-1.5 rounded-md bg-(--wash-on) pl-1.5 text-xs max-sm:h-9";

/**
 * "Send proposal to Halden, Friday" and Enter. The record and the day that were understood stand at
 * the end of the line, where both can be changed or taken off. The line is ready for the next one at
 * once, and what could not be saved comes back below it.
 */
export function AddTask({
  about,
  owner,
  label = "Add a task",
  placeholder = "Send proposal, Friday",
  autoFocus = false,
  onAdded,
  input: given,
  className,
}: {
  /** The record that each one is about. Without it the line is read for a name. */
  about?: Named | undefined;
  /** Whose they are, or null for nobody's. Without it they belong to whoever adds them. */
  owner?: string | null | undefined;
  label?: string;
  placeholder?: string;
  autoFocus?: boolean;
  onAdded?: (() => void) | undefined;
  input?: Ref<HTMLInputElement>;
  className?: string;
}) {
  const { records, zone } = useSource();
  const today = useToday(zone);
  // Each record keeps the words that were typed on its page.
  const name = about ? `task ${about.id}` : "task";
  const { text, form, setText, save, sent } = useLine(name);
  const chosen = (form as Chosen | undefined) ?? { on: today };
  const { fields } = useFields(records, "task");
  const is = fields?.find(({ field }) => field === "about");
  const own = useRef<HTMLInputElement>(null);
  useImperativeHandle(given, () => own.current!);
  const isTyped = !!text.trim();
  const read = readWith(text, chosen);
  const { record: found, isKnown } = useRecordIn(read, !!about || chosen.record !== undefined);
  const record = chosen.record === null ? undefined : (chosen.record ?? found);

  const choose = (next: Partial<Chosen>) => setText(text, { ...chosen, ...next });
  /** The keyboard goes on in the line once a list or a chip is gone. */
  const goOn = () => void setTimeout(() => own.current?.focus());
  function add() {
    if (!read.title) return;
    const links = about ? [about] : record ? [{ kind: record.kind, id: record.id }] : [];
    const one = (links: Named[]): Adding => ({
      ...{ kind: "task", id: crypto.randomUUID() },
      add: {
        title: read.title,
        ...(read.day && { due: read.day }),
        ...(owner !== undefined && { owner }),
        ...(links.length && { about: links.map(({ kind, id }) => ({ kind, id })) }),
      },
    });
    const task = one(links);
    // Whoever is quicker than the search gets what it finds, and never a guess.
    const isEarly = !about && !record && chosen.record === undefined && !isKnown;
    void save({
      ...{ operation: crypto.randomUUID(), called: read.title, one: task, text },
      ...{ from: name, form: chosen },
      ...(isEarly && {
        async ready() {
          const named = await recordNamed(records, read);
          if (!named) return undefined;
          const { record } = named;
          const about = record && { about: [{ kind: record.kind, id: record.id }] };
          return { ...task, add: { ...task.add, ...about } };
        },
      }),
    });
    setText("");
    onAdded?.();
  }
  return (
    <>
      <div
        className={cn(
          "flex min-h-(--line-h) flex-wrap items-center gap-x-(--space-2-5) border-b border-hair focus-within:border-hair-3",
          className,
        )}
      >
        <Plus aria-hidden className="size-4 shrink-0 text-icon" />
        <input
          ref={own}
          autoFocus={autoFocus}
          value={text}
          aria-label={label}
          placeholder={placeholder}
          autoComplete="off"
          enterKeyHint="done"
          data-line="task"
          onChange={({ target: { value } }) =>
            // Whoever empties it begins anew.
            setText(value, value ? chosen : undefined)
          }
          onKeyDown={(event) => {
            if (isComposing(event.nativeEvent)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              if (!event.repeat) add();
            } else if (event.key === "Escape") {
              event.preventDefault();
              event.stopPropagation();
              setText("");
              event.currentTarget.blur();
            }
          }}
          className="h-(--line-h) min-w-40 scroll-my-16 flex-1 bg-transparent outline-none placeholder:text-text-3 max-sm:text-base"
        />
        {isTyped && (
          <span className="flex min-w-0 items-center gap-1 max-sm:pb-(--space-1-5)">
            {about ? undefined : record ? (
              <RecordChip
                {...record}
                off={() => {
                  choose({ record: null });
                  goOn();
                }}
              />
            ) : (
              is?.type === "link" && (
                <AddOne
                  is={is}
                  add={(record) => {
                    choose({ record });
                    goOn();
                  }}
                />
              )
            )}
            {read.day ? (
              <span className={chip} title={wholeDay(read.day)}>
                <CalendarDays aria-hidden className="size-3.5 shrink-0 text-icon" />
                {dayLabel(read.day, today)}
                <Off
                  name="No date"
                  act={() => {
                    choose({ day: null });
                    goOn();
                  }}
                />
              </span>
            ) : (
              <DayPicker
                value=""
                pick={(day) => {
                  choose({ day });
                  goOn();
                }}
                aria-label="Add a date"
                title="Add a date"
                className="grid size-(--ctl-xs) place-items-center rounded-md text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-9"
              >
                <CalendarDays aria-hidden className="size-3.5" />
              </DayPicker>
            )}
          </span>
        )}
      </div>
      <OnTheirWay sent={sent} />
      <NotAdded
        line={name}
        isFree={!isTyped}
        className="border-b border-hair px-(--space-2)"
        change={(it) => {
          setText(it.text, it.form);
          own.current?.focus();
        }}
      />
    </>
  );
}

const Off = ({ name, act }: { name: string; act: () => void }) => (
  <button
    type="button"
    aria-label={name}
    title={name}
    onClick={act}
    className="grid h-full w-5 shrink-0 place-items-center rounded-md text-icon hover:text-foreground max-sm:w-9"
  >
    <X aria-hidden className="size-3" />
  </button>
);
/** What the task will be about. One that was chosen before is read again for its name. */
function RecordChip({ kind, id, off }: Named & { off: () => void }) {
  const { records } = useSource();
  useShown(
    records,
    useMemo(() => [id], [id]),
  );
  const name = useOf(records, id, () => records.called(id)) || "No name";
  return (
    <span className={chip}>
      <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />
      <span className="max-w-40 truncate" title={name}>
        {name}
      </span>
      <Off name={`Not about ${name}`} act={off} />
    </span>
  );
}

/** So long a save takes before somebody sees that it goes on. */
const SLOW = 800;
/** Those that take long. A quick one stands in the list before anybody looks for it. */
function OnTheirWay({ sent }: { sent: Sent[] }): ReactNode {
  return sent
    .filter(({ problem }) => !problem)
    .map(({ operation, called }) => <Slow key={operation} called={called} />);
}
function Slow({ called }: { called: string }) {
  const [isSlow, setSlow] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), SLOW);
    return () => clearTimeout(timer);
  }, []);
  if (!isSlow) return null;
  return (
    <p
      role="status"
      className="flex min-h-(--line-h) items-center gap-2 border-b border-hair px-(--space-2) text-text-3"
    >
      <span className="min-w-0 truncate">{called}</span> <span className="shrink-0">Adding…</span>
    </p>
  );
}
