import { Combobox } from "@base-ui/react/combobox";
import { Check, ChevronDown } from "lucide-react";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
} from "react";

import {
  ComboboxList,
  ComboboxRoot,
  ComboboxTrigger,
  ListSearch,
  listSearch,
  type Item,
} from "@/components/ui/combobox";
import { onlyCloses } from "@/lib/press-outside";
import { cn } from "@/lib/utils";
import { cellOf, linesOf, textsOf } from "@/sync/records/columns";
import type { At } from "@/sync/records/edits";
import { newName } from "@/sync/records/newcomers";
import type { RecordsOfPage } from "@/sync/records/records";
import type { FieldType } from "@/sync/records/types";
import {
  useCell,
  useColumn,
  useSeen,
  useShown as useShownRecords,
} from "@/sync/records/use-records";
import { oneOf } from "./changes";
import { partOfEditor, type EditorProps } from "./leaving";
import { useSay } from "./messages";
import { fits, noteOf, useAddsOptions, useOffer } from "./offer";
import { NewMark } from "./record-mark";
import { isTrashed, useShown, useSource, wordsOf, type Source } from "./source";
import { hasDots, MarkOf, Value } from "./value";

const none: string[] = [];
/** Chooses an option, a person or another record. */
export function Choice({
  is,
  label,
  now,
  kept,
  nothing,
  taken = none,
  typed = "",
  startsOpen = false,
  isBare = false,
  choose,
  closed,
  onKeyDown,
  onListKeyDown,
  className,
  children,
  isLeft,
  isInCell = false,
  search,
  ...trigger
}: {
  is: FieldType;
  label: string;
  /** What is chosen, or empty. */
  now: string;
  /** What the record has saved, if that is not what is chosen. */
  kept?: string | undefined;
  /** What the field for typing says, if there is more to say than that. */
  search?: string | undefined;
  /** What choosing nothing is called. Without it something has to be chosen. */
  nothing?: string | undefined;
  /** These are chosen elsewhere already. */
  taken?: string[];
  /** The first letters of the search. */
  typed?: string;
  startsOpen?: boolean;
  /** It stands in the place of the value and looks like it. */
  isBare?: boolean;
  choose: (value: string, isByKey: boolean) => void;
  /** The list went without a choice. */
  closed?: (how: "away" | "escape" | "other") => void;
  onListKeyDown?: (event: KeyboardEvent) => void;
  /** It goes together with its list, and whoever put it here takes the keyboard. */
  isLeft?: () => boolean;
  /** A press on another cell goes there at once. */
  isInCell?: boolean;
} & Omit<ComponentProps<typeof ComboboxTrigger>, "aria-label" | "className" | "is"> & {
    className: string;
  }) {
  const source = useSource();
  const [text, setText] = useState(typed);
  const [isOpen, setOpen] = useState(startsOpen);
  const { items, status } = useOffer(is, text, taken, isOpen, now, kept);
  const adds = useAddsOptions(is);
  const empty: Item[] = nothing && !text ? [{ value: "", label: nothing }] : [];
  const isLink = is.type === "link";
  const isShort = !isLink && !adds && !text && !status && items.length <= FEW;
  const chosen = now ? { value: now, label: wordsOf(source, is, now) } : null;
  return (
    <ComboboxRoot
      items={[...items, ...empty]}
      // What the server or the options have for it is the list already.
      {...((isLink || is.type === "choice") && { filter: null })}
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
        const isAway = reason === "focus-out" || (reason === "outside-press" && !onlyCloses());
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
          // A space opens the list, and in a name that somebody types fast it is one of the letters.
          const isLetter = event.key.length === 1 && (isOpen || event.key !== " ");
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
        {!isBare && <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />}
      </ComboboxTrigger>
      <ComboboxList
        {...partOfEditor}
        {...(isInCell && { "data-in-cell": "" })}
        align="start"
        aria-label={label}
        isShort={isShort}
        className={isBare ? "w-60" : cn("w-(--anchor-width)", isLink ? "min-w-64" : "min-w-56")}
        search={search ?? (isLink ? `Find a ${is.kind}` : `Search ${label.toLowerCase()}`)}
        {...(adds && !search && { placeholder: "Find or add" })}
        empty={status && !items.length ? "" : undefined}
        status={status}
        finalFocus={() => !isLeft?.()}
        onKeyDown={(event) => {
          // What they typed stays until there is something to choose.
          if (event.key === "Enter" && isLink && !items.length) {
            event.preventDefault();
            event.preventBaseUIHandler();
          }
          onListKeyDown?.(event);
        }}
      />
    </ComboboxRoot>
  );
}

/** What stands last where a filter can also ask for nothing at all. */
const emptyItem: Item = { value: "", label: "Empty" };
/** So few that nobody needs to search among them. */
const FEW = 7;
/**
 * Several options, people or records, of which any can be chosen. It stands in something that is
 * open already, such as a filter.
 */
export function PickMany({
  is,
  label,
  search,
  value,
  most,
  full = `${String(most)} are the most that one filter can have.`,
  empty,
  nothing,
  sets = false,
  typed = "",
  near = none,
  pick,
}: {
  is: FieldType;
  label: string;
  /** What the field for typing says, if there is more to say than that. */
  search?: string;
  value: string[];
  /** So many can be chosen. */
  most: number;
  /** What it says once that many are. */
  full?: string;
  /** What choosing nothing is called, where one press is the whole choice. */
  nothing?: string | undefined;
  /** A record gets what is chosen. So only what is offered now can be, and somebody new as well. */
  sets?: boolean;
  /** The first letters of the search. */
  typed?: string;
  /** These records stand before the others, such as those who work at a company. */
  near?: string[];
  /** Whether nothing at all is chosen, where that is one of the choices. */
  empty?: boolean | undefined;
  pick: (value: string[], isEmpty: boolean) => void;
}) {
  const source = useSource();
  const { records } = source;
  const [text, setText] = useState(typed);
  const isLink = is.type === "link";
  const isChoice = is.type === "choice";
  const canAdd = useAddsOptions(is);
  const adds = sets && canAdd;
  // What a record has already stays in the list, also once the team took that option away.
  const all = isChoice ? value.join("\n") : (value[0] ?? "");
  const now = sets ? all : undefined;
  const { items: found, status } = useOffer(is, text, none, true, now);
  const known = [
    ...found.filter(({ value }) => near.includes(value)),
    ...found.filter(({ value }) => !near.includes(value)),
  ];
  // What is chosen stands first when the list opens, and holds still after that.
  const [first] = useState(value);
  useShownRecords(records, isLink ? first : none);
  const itemOf = (id: string): Item => {
    const there = known.find((one) => one.value === id);
    if (there) return there;
    const isNew = newName(id) !== undefined;
    const mark = isLink && (isNew ? <NewMark kind={is.kind} /> : <MarkOf kind={is.kind} id={id} />);
    const note = isNew
      ? "New"
      : isLink
        ? noteOf(source, records.get(id)?.kind ?? is.kind, id)
        : undefined;
    return { value: id, label: wordsOf(source, is, id), mark, note };
  };
  const added = isLink
    ? value.filter((id) => newName(id) !== undefined && !first.includes(id))
    : none;
  const isLong = isLink || known.length > FEW;
  const isSeen = isLong || adds || !!text;
  const items =
    isLong && !text
      ? [
          ...[...new Set([...added, ...first, ...near])].map(itemOf),
          ...known.filter((one) => ![...first, ...near].includes(one.value)),
        ]
      : known.filter((one) => isLink || (sets && isChoice) || fits(one.label, text));
  const hasEmpty = empty !== undefined && !text;
  const last: Item[] = hasEmpty
    ? [emptyItem]
    : nothing && !text
      ? [{ value: "", label: nothing }]
      : [];
  const field = (
    <Combobox.Input
      autoFocus
      aria-label={search ?? (isLink ? `Find a ${is.kind}` : `Search ${label.toLowerCase()}`)}
      placeholder={search ?? (isLink ? `Find a ${is.kind}` : adds ? "Find or add" : "Search")}
      // A short list has the keyboard too, for the arrows and for whoever types right away.
      inputMode={isSeen ? "text" : "none"}
      className={listSearch}
    />
  );
  return (
    <Combobox.Root
      inline
      open
      multiple
      items={[...items, ...last]}
      filter={null}
      value={[...value.map(itemOf), ...(empty ? [emptyItem] : [])]}
      isItemEqualToValue={(a: Item, b: Item) => a.value === b.value}
      autoHighlight={"always" as unknown as boolean}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        if (reason === "input-change" || reason === "input-clear") setText(next);
      }}
      onValueChange={(next: Item[]) => {
        const all = next.map((one) => one.value).filter(Boolean);
        if (all.length > most) return;
        // What somebody typed is a name now, and they can look for the next one.
        if (all.some((id) => newName(id) !== undefined && !value.includes(id))) setText("");
        pick(all, next.includes(emptyItem));
      }}
    >
      <ListSearch isSeen={isSeen}>{field}</ListSearch>
      <Combobox.Empty className="py-4 text-center text-text-2 empty:hidden">
        {status ? "" : "Nothing found"}
      </Combobox.Empty>
      <Combobox.List
        className={cn(
          "max-h-72 min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden",
          hasEmpty && "scroll-pb-12 pb-0",
        )}
      >
        {(item: Item) => {
          const row = (
            <Combobox.Item
              key={item.value}
              value={item}
              className={cn(
                "flex min-h-(--ctl-sm) cursor-pointer items-center gap-2 rounded-md px-2 py-1 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11",
                !item.value && "text-text-2",
              )}
            >
              {item === emptyItem ? markOfNone(is) : item.mark}
              <span className="truncate">{item.label}</span>
              {item.note && (
                <span className="min-w-0 flex-1 truncate text-text-3">{item.note}</span>
              )}
              <Combobox.ItemIndicator
                render={<Check aria-hidden className="ml-auto size-4 shrink-0" />}
              />
            </Combobox.Item>
          );
          if (item !== emptyItem) return row;
          return (
            <div key="" className="sticky bottom-0 -mx-1 mt-1 border-t border-hair bg-popover p-1">
              {row}
            </div>
          );
        }}
      </Combobox.List>
      {(status ?? value.length >= most) && (
        <p role="status" className="px-2 py-1.5 text-pretty text-text-2">
          {value.length >= most ? full : status}
        </p>
      )}
    </Combobox.Root>
  );
}

/** As wide as the marks above it. */
const markOfNone = (is: FieldType) =>
  is.type === "person" || is.type === "link" ? (
    <span aria-hidden className="size-5 shrink-0 rounded-full border border-dashed border-hair-3" />
  ) : (
    hasDots(is) && <span aria-hidden className="mx-1 size-1.5 shrink-0" />
  );

/**
 * Say something else in a cell at once: an option, a person, a record or any text. Gives false
 * where the block does more with that value, and says itself what became of it.
 */
export function chooseIn({ records, block }: Source, at: At, next: string) {
  if (block.choose?.([at.id], at, next)) return false;
  const { is, main, of, isOne } = records.column(at)!;
  const { text } = records.cell(at);
  if (of && !isOne && text && isTrashed(records, is, text)) {
    // The first one is in the trash and keeps its link, so this one goes beside it.
    records.set({ ...at, column: cellOf.added(of) }, next);
    if (main) records.set({ ...at, column: cellOf.chosen(main) }, next);
  } else records.set(at, next);
  return true;
}

/** Those in a cell with all values who are in the trash. They keep the link, and nobody sees them. */
export function hiddenIn(records: RecordsOfPage, at: At) {
  const { is, isAll } = records.column(at)!;
  return isAll ? linesOf(records.cell(at).text).filter((one) => isTrashed(records, is, one)) : [];
}
/** Say nothing in a cell any more. Of several that are chosen together it is all that they see. */
export function emptyIn(records: RecordsOfPage, cell: At) {
  const at = records.changedIn(cell);
  if (records.cell(at).text) records.set(at, hiddenIn(records, at).join("\n"));
}

/** One of the same choices, for something that is open already. Empty for none. */
export const PickOne = ({
  choose,
  ...props
}: {
  is: FieldType;
  label: string;
  nothing?: string | undefined;
  choose: (value: string) => void;
}) => <PickMany {...props} sets value={none} most={1} pick={([one = ""]) => choose(one)} />;

/** Chooses the value of a cell. What somebody chooses is saved at once. */
export function Picker({ at, label, place, typed = "", leave: left, controlRef }: EditorProps) {
  const source = useSource();
  const { records } = source;
  const say = useSay();
  // Somebody can change the options while the list is open.
  const column = useColumn(records, at)!;
  const { is, needed, of, main } = column;
  const cell = useCell(records, at);
  const now = useShown(is, cell.text);
  const seen = useSeen(records, at.id);
  const trigger = useRef<HTMLButtonElement>(null);
  const isLeft = useRef(false);
  const leave: typeof left = (to) => {
    isLeft.current = true;
    left(to);
  };
  useEffect(() => {
    if (controlRef) controlRef.current = trigger.current;
  }, [controlRef]);
  const taken = useMemo(
    () => (of && seen ? textsOf(seen, of).filter((one) => one !== now) : []),
    [of, seen, now],
  );
  /**
   * Whoever has one already sees all of them behind the list of a cell, with what each link says.
   * On a page they stand below each other.
   */
  const hasMore = place === "cell" && !!of && !column.isOne && !!now;
  return (
    <Choice
      {...{ is, label, now, taken, typed }}
      kept={cell.saved}
      ref={trigger}
      isLeft={() => isLeft.current}
      isInCell={place === "cell"}
      autoFocus
      isBare
      startsOpen={!hasMore || !!typed}
      nothing={needed || !now ? undefined : is.type === "person" ? "Nobody" : "Leave empty"}
      choose={(next, isByKey) => {
        if (next !== now) {
          chooseIn(source, at, next);
          if (next && place !== "cell" && at.column === main)
            say(`${wordsOf(source, is, next)} is the main ${oneOf(is)}`, { isChange: true });
        }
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
          ? "h-full px-2 outline-none"
          : "h-(--row-h) rounded-md px-2 outline-2 -outline-offset-2 outline-ring max-sm:h-11"
      }
    />
  );
}
