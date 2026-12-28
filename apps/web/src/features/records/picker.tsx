import { ChevronDown } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";

import { called, PersonPicture } from "@/components/person";
import { ComboboxList, ComboboxRoot, ComboboxTrigger, type Item } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import { cellOf, textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import type { FieldType } from "@/sync/records/types";
import { useCell, useSeen } from "@/sync/records/use-records";
import { partOfEditor, type EditorProps } from "./leaving";
import { isTrashed, useShown, useSource, wordsOf } from "./source";
import { Dot, Value } from "./value";

/** So long nobody types before records are looked for. */
const PAUSE = 150;

type Offer = {
  items: Item[];
  /** Below the list: that it is not all, or not there. */
  status?: string | undefined;
};

/** Whether a name has every word that somebody typed, however they write its letters. */
function fits(name: string, text: string) {
  const plain = (it: string) => it.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase();
  return plain(text)
    .split(/\s+/)
    .every((word) => plain(name).includes(word));
}

/** Everything that this field can say, as far as it is known here. */
function useOffer(is: FieldType, text: string, taken: string[], isOpen: boolean): Offer {
  const { records, members } = useSource();
  const kind = is.type === "link" ? is.kind : undefined;
  const [answer, setAnswer] = useState<{
    text: string;
    found: Awaited<ReturnType<typeof records.find>>;
  }>();
  useEffect(() => {
    if (!kind || !isOpen) return;
    let isLate = false;
    const timer = setTimeout(
      () => void records.find(kind, text).then((found) => isLate || setAnswer({ text, found })),
      text ? PAUSE : 0,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, kind, text, isOpen]);
  return useMemo(() => {
    if (is.type === "choice")
      return {
        items: is.options.map((option) => ({
          ...{ value: option.id, label: option.name, mark: <Dot option={option} /> },
        })),
      };
    if (is.type === "person") {
      if (!members) return { items: [], status: "Loading the members…" };
      const items = [...members.values()].map((member) => ({
        ...{ value: member.account_id, label: called(member) },
        mark: <PersonPicture person={member} className="size-5 text-[0.625rem]" />,
      }));
      return { items: items.toSorted((a, b) => a.label.localeCompare(b.label, "en")) };
    }
    if (!answer) return { items: [], status: "Searching…" };
    const { found } = answer;
    if (!found) return { items: [], status: "Could not search. Check your connection." };
    // The last answer stays until the next one is here. Enter must not choose a record from it
    // that is not what they typed.
    const isLast = answer.text !== text;
    const items = found.found
      .filter(({ id, name }) => !taken.includes(id) && (!isLast || fits(name, text)))
      .map(({ id, name }) => ({ value: id, label: name || "No name" }));
    if (isLast && !items.length) return { items, status: "Searching…" };
    return { items, status: found.isAll ? undefined : "Type to find another one." };
  }, [is, members, answer, taken, text]);
}

const none: string[] = [];
/** Chooses an option, a person or another record. */
export function Choice({
  is,
  label,
  now,
  nothing,
  taken = none,
  typed = "",
  startsOpen = false,
  choose,
  closed,
  onKeyDown,
  onListKeyDown,
  className,
  children,
  ...trigger
}: {
  is: FieldType;
  label: string;
  /** What is chosen, or empty. */
  now: string;
  /** What choosing nothing is called. Without it something has to be chosen. */
  nothing?: string | undefined;
  /** These are chosen elsewhere already. */
  taken?: string[];
  /** The first letters of the search. */
  typed?: string;
  startsOpen?: boolean;
  choose: (value: string, isByKey: boolean) => void;
  /** The list went without a choice. */
  closed?: (how: "away" | "escape" | "other") => void;
  onListKeyDown?: (event: KeyboardEvent) => void;
} & Omit<ComponentProps<typeof ComboboxTrigger>, "aria-label" | "className" | "is"> & {
    className: string;
  }) {
  const source = useSource();
  const [text, setText] = useState(typed);
  const [isOpen, setOpen] = useState(startsOpen);
  const { items, status } = useOffer(is, text, taken, isOpen);
  const empty: Item[] = nothing && !text ? [{ value: "", label: nothing }] : [];
  const isLink = is.type === "link";
  const chosen = now ? { value: now, label: wordsOf(source, is, now) } : null;
  return (
    <ComboboxRoot
      items={[...items, ...empty]}
      // The server looks for records, and the list here is what it found.
      {...(isLink && { filter: null })}
      value={chosen}
      isItemEqualToValue={(a: Item, b: Item) => a.value === b.value}
      // With "always" the first one is ready for Enter also when a letter opened the list. The
      // component takes it, and only its types leave it out.
      autoHighlight={(text ? "always" : true) as boolean}
      open={isOpen}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        // Choosing one writes its name there, which nobody typed.
        if (reason === "input-change" || reason === "input-clear") setText(next);
      }}
      onOpenChange={(open, { reason }) => {
        setOpen(open);
        if (open) return setText("");
        if (reason === "item-press") return;
        const isAway = reason === "outside-press" || reason === "focus-out";
        closed?.(isAway ? "away" : reason === "escape-key" ? "escape" : "other");
      }}
      onValueChange={(next: Item | null, { event }) =>
        // Enter in the list presses the item too, and then nobody counts the presses.
        choose(next ? next.value : now, !(event instanceof MouseEvent) || event.detail === 0)
      }
    >
      <ComboboxTrigger
        aria-label={label}
        onKeyDown={(event) => {
          onKeyDown?.(event);
          const isLetter = event.key.length === 1 && event.key !== " ";
          if (event.defaultPrevented || !isLetter || event.metaKey || event.ctrlKey) return;
          event.preventDefault();
          // Whoever types fast is here until the search has the keyboard.
          setText((now) => (isOpen ? now + event.key : event.key));
          setOpen(true);
        }}
        className={cn("flex w-full min-w-0 cursor-pointer items-center gap-2 text-left", className)}
        {...trigger}
      >
        <span className="flex min-w-0 flex-1">{children ?? <Value is={is} text={now} />}</span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
      </ComboboxTrigger>
      <ComboboxList
        {...partOfEditor}
        align="start"
        aria-label={label}
        search={isLink ? `Find a ${is.kind}` : `Search ${label.toLowerCase()}`}
        empty={status && !items.length ? "" : undefined}
        status={status}
        {...(onListKeyDown && { onKeyDown: onListKeyDown })}
      />
    </ComboboxRoot>
  );
}

/** Say something else in a cell at once: an option, a person, a record or any text. */
export function chooseIn(records: RecordsOfPage, at: At, next: string) {
  const { is, main, of } = records.column(at)!;
  const { text } = records.cell(at);
  if (main && text && isTrashed(records, is, text)) {
    // The main one is in the trash and keeps its link, so this one goes beside it.
    records.set({ ...at, column: cellOf.added(of!) }, next);
    records.set({ ...at, column: cellOf.chosen(main) }, next);
  } else records.set(at, next);
}

/** Chooses the value of a cell. What somebody chooses is saved at once. */
export function Picker({ at, label, place, typed = "", leave, controlRef }: EditorProps) {
  const { records } = useSource();
  const column = records.column(at)!;
  const { is, needed, of } = column;
  const now = useShown(is, useCell(records, at).text);
  const seen = useSeen(records, at.id);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (controlRef) controlRef.current = trigger.current;
  }, [controlRef]);
  const taken = useMemo(
    () => (of && seen ? textsOf(seen, of).filter((one) => one !== now) : []),
    [of, seen, now],
  );
  /** Whoever has a company already sees all of them behind the list, with their job titles. */
  const hasMore = !!of && !column.isOne && !!now;
  return (
    <Choice
      {...{ is, label, now, taken, typed }}
      ref={trigger}
      autoFocus
      startsOpen={!hasMore || !!typed}
      nothing={needed || !now ? undefined : is.type === "person" ? "Nobody" : "Leave empty"}
      choose={(next, isByKey) => {
        if (next !== now) chooseIn(records, at, next);
        leave(place === "cell" && isByKey ? "down" : "here");
      }}
      closed={(how) => {
        if (how !== "escape" || !hasMore) leave(how === "away" ? "away" : "here");
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") leave("here");
        else if (event.key === "Tab" && place === "cell") {
          event.preventDefault();
          leave(event.shiftKey ? "left" : "right");
        }
      }}
      onListKeyDown={(event) => {
        if (event.key !== "Tab") return;
        event.preventDefault();
        leave(place === "page" ? "here" : event.shiftKey ? "left" : "right");
      }}
      className={
        place === "cell"
          ? "h-full bg-card px-(--space-3) outline-none"
          : "h-(--row-h) rounded-md bg-card px-2 outline-2 outline-ring max-sm:h-11"
      }
    />
  );
}
