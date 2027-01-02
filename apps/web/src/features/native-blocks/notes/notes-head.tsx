import { Menu } from "@base-ui/react/menu";
import { ChevronDown, Plus, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type Ref } from "react";

import { MenuChoice, MenuRule, menuItem, menuSurface } from "@/components/menu";
import { calledAmong } from "@/components/person";
import { Button } from "@/components/ui/button";
import { ComboboxList, ComboboxRoot, ComboboxTrigger } from "@/components/ui/combobox";
import type { Offered } from "@/features/records/picker";
import { NameOf } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { personIn, useSource, type Source } from "@/features/records/source";
import { Face, whoIs } from "@/features/records/who";
import { useSubjects } from "@/features/records/subjects";
import { cn } from "@/lib/utils";
import type { By, Named, Writer } from "@/sync/records/types";
import { useOf, useShown } from "@/sync/records/use-records";
import type { AllNotes } from "./all-notes";
import type { Asked } from "./kept";

const chip =
  "flex h-(--ctl-xs) min-w-0 cursor-pointer items-center gap-1 rounded-md px-1.5 text-text-2 hover:bg-(--wash-hover) hover:text-foreground aria-expanded:bg-(--wash-on) max-sm:h-9";

/** Over the list: the search, the way to a new note, and by whom and about whom they are. */
export function NotesHead({
  asked,
  ask,
  notes: { said, writers },
  add,
}: {
  asked: Asked;
  ask: (change: Partial<Asked>) => void;
  notes: AllNotes;
  /** Missing for whoever only reads. */
  add: (() => void) | undefined;
}) {
  const { search, by, about } = asked;
  return (
    <div className="flex shrink-0 flex-col gap-1 border-b border-hair px-(--space-3) py-(--space-2)">
      <div className="flex items-center gap-1.5">
        <label
          role="search"
          className="flex h-(--ctl) min-w-0 flex-1 items-center gap-2 surface-field rounded-lg px-2.5 max-sm:h-11"
        >
          <Search aria-hidden className="size-4 shrink-0 text-icon" />
          <input
            type="text"
            role="searchbox"
            enterKeyHint="search"
            maxLength={200}
            aria-label="Search notes"
            placeholder="Search notes"
            spellCheck={false}
            autoComplete="off"
            value={search}
            onChange={({ target }) => ask({ search: target.value })}
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !search || event.nativeEvent.isComposing) return;
              event.preventDefault();
              event.stopPropagation();
              ask({ search: "" });
            }}
            className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint max-sm:text-base"
          />
        </label>
        {add && (
          <Button
            variant="outline"
            className="w-(--ctl) px-0 [&_svg]:size-4 max-sm:size-11"
            aria-label="New note"
            aria-keyshortcuts="N"
            title="New note  N"
            onClick={add}
          >
            <Plus aria-hidden />
          </Button>
        )}
      </div>
      <div className="flex min-w-0 items-center gap-1">
        <ByChip {...{ by, writers }} choose={(by) => ask({ by })} />
        <AboutChip about={about} choose={(about) => ask({ about })} />
        <span
          role="status"
          className="ml-auto shrink-0 pr-1 text-xs whitespace-nowrap text-text-3 tabular-nums"
        >
          {said}
        </span>
      </div>
    </div>
  );
}

/** As low as in a list, because there can be many writers. */
const row = cn(menuItem, "min-h-(--ctl-sm)");
const keyOf = ({ person, agent }: Writer) => JSON.stringify([person, agent ?? null]);
/** How a writer is named in the list and on the chip. */
function nameOf(source: Source, writer: Writer, all: Writer[]) {
  const found = personIn(source, writer.person);
  const { agent } = writer;
  const entry = { person: found?.person, ...(agent && { agent }) } as By;
  const name = whoIs(source.people, entry);
  const isShared = all.some((one) => one.agent === agent && one.person !== writer.person);
  const short = agent
    ? isShared
      ? name
      : agent
    : found
      ? calledAmong(source.people, found.person, true)
      : name;
  return { entry, name, short, hasLeft: !!found?.left };
}

function ByChip({
  by,
  writers = [],
  choose,
}: {
  by: Writer | undefined;
  writers: Writer[] | undefined;
  choose: (by: Writer | undefined) => void;
}) {
  const source = useSource();
  const now = by && nameOf(source, by, writers);
  const all = writers
    .map((writer) => ({ writer, ...nameOf(source, writer, writers) }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
  return (
    <Menu.Root>
      <Menu.Trigger
        className={cn(chip, "shrink-0", by && "bg-(--wash-on) font-medium text-foreground")}
      >
        <span className="max-w-32 truncate">{now ? `By ${now.short}` : "By anyone"}</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 text-icon" />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="start" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "outline-none")}>
            <Menu.RadioGroup
              value={by ? keyOf(by) : ""}
              onValueChange={(key: string) =>
                choose(writers.find((writer) => keyOf(writer) === key))
              }
            >
              {all.map(({ writer, entry, name, hasLeft }) => (
                <MenuChoice key={keyOf(writer)} value={keyOf(writer)} className={row}>
                  <Face entry={entry} />
                  <span className="min-w-0 wrap-anywhere">
                    {name}
                    {hasLeft && <span className="text-text-3"> left</span>}
                  </span>
                </MenuChoice>
              ))}
              {!all.length && (
                <Menu.Item disabled className={cn(menuItem, "text-text-3")}>
                  Nobody yet
                </Menu.Item>
              )}
            </Menu.RadioGroup>
            {by && (
              <>
                <MenuRule />
                <Menu.Item className={row} onClick={() => choose(undefined)}>
                  Anyone
                </Menu.Item>
              </>
            )}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

function AboutChip({
  about,
  choose,
}: {
  about: Named | undefined;
  choose: (about: Named | undefined) => void;
}) {
  const [text, setText] = useState("");
  const [isOpen, setOpen] = useState(false);
  const { items, status } = useSubjects("note", text, isOpen);
  const trigger = useRef<HTMLButtonElement>(null);
  const off = useRef<HTMLButtonElement>(null);
  const isChosenHere = useRef(false);
  // The button that somebody pressed is gone, and another one stands in its place.
  useEffect(() => {
    if (!isChosenHere.current) return;
    isChosenHere.current = false;
    // The list gives the keyboard away when it closes, and this comes after that.
    const timer = setTimeout(() => (about ? off : trigger).current?.focus(), 50);
    return () => clearTimeout(timer);
  }, [about]);
  const take = (next: Named | undefined) => {
    isChosenHere.current = true;
    choose(next);
  };
  if (about) return <Chosen {...about} ref={off} clear={() => take(undefined)} />;
  const label = "Find a contact, company or deal";
  return (
    <ComboboxRoot
      items={items}
      filter={null}
      value={null}
      autoHighlight={"always" as unknown as boolean}
      open={isOpen}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        if (reason === "input-change" || reason === "input-clear") setText(next);
      }}
      onOpenChange={(open) => {
        setOpen(open);
        setText("");
      }}
      onValueChange={(next: Offered | null) => {
        if (next?.kind) take({ kind: next.kind, id: next.value });
      }}
    >
      <ComboboxTrigger ref={trigger} aria-label="About anything" className={chip}>
        <span className="truncate">About anything</span>
        <ChevronDown aria-hidden className="size-3 shrink-0 text-icon" />
      </ComboboxTrigger>
      <ComboboxList
        align="start"
        className="w-72"
        aria-label={label}
        search={label}
        empty={status && !items.length ? "" : "Nothing found"}
        status={status}
      />
    </ComboboxRoot>
  );
}
/** The record that the notes are about, with the way to all others. */
function Chosen({
  kind,
  id,
  clear,
  ref,
}: Named & { clear: () => void; ref: Ref<HTMLButtonElement> }) {
  const { records } = useSource();
  useShown(records, [id]);
  const name = useOf(records, id, () => records.called(id));
  return (
    <span
      title={name}
      className="flex h-(--ctl-xs) min-w-0 items-center gap-1.5 rounded-md bg-(--wash-on) pl-1.5 max-sm:h-9"
    >
      <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />
      <NameOf id={id} className="truncate font-medium" />
      <button
        ref={ref}
        type="button"
        aria-label="About anything"
        title="About anything"
        onClick={clear}
        className="grid h-full w-5 shrink-0 cursor-pointer place-items-center rounded-md text-icon hover:text-foreground max-sm:w-9"
      >
        <X aria-hidden className="size-3" />
      </button>
    </span>
  );
}
