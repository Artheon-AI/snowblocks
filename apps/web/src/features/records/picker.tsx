import { ChevronDown } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { called, PersonPicture } from "@/components/person";
import { ComboboxList, ComboboxRoot, ComboboxTrigger, type Item } from "@/components/ui/combobox";
import { cn } from "@/lib/utils";
import { cellOf, textsOf } from "@/sync/records/columns";
import type { FieldType } from "@/sync/records/types";
import { useCell, useSeen } from "@/sync/records/use-records";
import { partOfEditor, type EditorProps } from "./leaving";
import { useShown, useSource, wordsOf } from "./source";
import { Dot, Value } from "./value";

/** So long nobody types before records are looked for. */
const PAUSE = 150;

type Offer = {
  items: Item[];
  /** Below the list: that it is not all, or not there. */
  status?: string | undefined;
};

/** Everything that this field can say, as far as it is known here. */
function useOffer(is: FieldType, text: string, taken: string[]): Offer {
  const { records, members } = useSource();
  const kind = is.type === "link" ? is.kind : undefined;
  const [answer, setAnswer] = useState<Awaited<ReturnType<typeof records.find>> | "asked">("asked");
  useEffect(() => {
    if (!kind) return;
    let isLate = false;
    const timer = setTimeout(
      () => void records.find(kind, text).then((found) => isLate || setAnswer(found)),
      text ? PAUSE : 0,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, kind, text]);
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
    if (answer === "asked") return { items: [], status: "Searching…" };
    if (!answer) return { items: [], status: "Could not search. Check your connection." };
    const items = answer.found
      .filter(({ id }) => !taken.includes(id))
      .map(({ id, name }) => ({ value: id, label: name || "No name" }));
    return {
      items,
      status: answer.isAll ? undefined : "Type the whole name to find another one.",
    };
  }, [is, members, answer, taken]);
}

/** Chooses an option, a person or another record. What somebody chooses is saved at once. */
export function Picker({ at, label, place, typed = "", leave, controlRef }: EditorProps) {
  const source = useSource();
  const { records } = source;
  const column = records.column(at)!;
  const { is, needed, of } = column;
  const saved = useCell(records, at).text;
  const now = useShown(is, saved);
  const seen = useSeen(records, at.id);
  const [text, setText] = useState(typed);
  // Whoever has a company already sees all of them first, with their job titles.
  const [isOpen, setOpen] = useState(!(of && !column.isOne && now) || !!typed);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (controlRef) controlRef.current = trigger.current;
  }, [controlRef]);
  const taken = useMemo(
    () => (of && seen ? textsOf(seen, of).filter((one) => one !== now) : []),
    [of, seen, now],
  );
  const { items, status } = useOffer(is, text, taken);
  const nothing: Item[] =
    needed || !now || text
      ? []
      : [{ value: "", label: is.type === "person" ? "Nobody" : "Leave empty" }];
  const isLink = is.type === "link";
  const chosen = now ? { value: now, label: wordsOf(source, is, now) } : null;
  return (
    <ComboboxRoot
      items={[...items, ...nothing]}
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
        // Behind the list are the other companies.
        if (reason === "escape-key" && of && !column.isOne && now) return;
        leave(reason === "outside-press" || reason === "focus-out" ? "away" : "here");
      }}
      onValueChange={(next: Item | null) => {
        if (next && next.value !== now) {
          if (saved && !now && column.main) {
            // The main one is in the trash and keeps its link, so this one goes beside it.
            records.set({ ...at, column: cellOf.added(of!) }, next.value);
            records.set({ ...at, column: cellOf.chosen(column.main) }, next.value);
          } else records.set(at, next.value);
        }
        leave("here");
      }}
    >
      <ComboboxTrigger
        ref={trigger}
        autoFocus
        aria-label={label}
        onKeyDown={(event) => {
          if (event.key === "Escape") leave("here");
          else if (event.key === "Tab" && place === "cell") {
            event.preventDefault();
            leave(event.shiftKey ? "left" : "right");
          } else if (
            event.key.length === 1 &&
            event.key !== " " &&
            !event.metaKey &&
            !event.ctrlKey
          ) {
            event.preventDefault();
            setText(event.key);
            setOpen(true);
          }
        }}
        className={cn(
          "flex w-full min-w-0 cursor-pointer items-center gap-2 bg-card text-left",
          place === "cell"
            ? "h-full px-(--space-3) outline-none"
            : "h-(--row-h) rounded-md px-2 outline-2 outline-ring max-sm:h-11",
        )}
      >
        <span className="flex min-w-0 flex-1">
          <Value is={is} text={now} />
        </span>
        <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
      </ComboboxTrigger>
      <ComboboxList
        {...partOfEditor}
        align="start"
        aria-label={label}
        search={isLink ? `Find a ${is.kind}` : `Search ${label.toLowerCase()}`}
        empty={status && !items.length ? "" : undefined}
        status={status}
        onKeyDown={(event) => {
          if (event.key !== "Tab") return;
          event.preventDefault();
          leave(place === "page" ? "here" : event.shiftKey ? "left" : "right");
        }}
      />
    </ComboboxRoot>
  );
}
