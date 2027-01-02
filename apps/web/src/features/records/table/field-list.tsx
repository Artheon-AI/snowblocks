import { Combobox } from "@base-ui/react/combobox";
import {
  AlignLeft,
  AtSign,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  CircleDot,
  Clock,
  Euro,
  Hash,
  Link2,
  ListTodo,
  Check,
  Phone,
  Plus,
  SquareCheck,
  Star,
  Tag,
  Tags,
  Type,
  UserRound,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { ListSearch, listSearch } from "@/components/ui/combobox";
import { useLook } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { isStatus } from "@/features/records/value";
import { cn } from "@/lib/utils";
import { ownType } from "@/sync/records/reading";
import type { Field, FieldType } from "@/sync/records/types";
import { LONGEST } from "./condition";

const icons: Partial<Record<FieldType["type"], LucideIcon>> = {
  ...{
    number: Hash,
    money: Euro,
    date: CalendarDays,
    moment: CalendarDays,
    days: Clock,
    choice: Tag,
    person: UserRound,
    yes_no: SquareCheck,
  },
  ...{ link: Link2, email: AtSign, phone: Phone },
  ...{ website: Link2, domain: Link2, profile: Link2 },
};
/** Those of the team that look different from what they are saved as. */
const ofTeam: Partial<Record<NonNullable<Field["own_type"]>, LucideIcon>> = {
  ...{ several: Tags, link: Link2, rating: Star },
};
/** What kind of value a field holds, or what kind of record it leads to. */
export function FieldIcon({ is, of }: { is: FieldType; of?: string | undefined }) {
  const look = useLook(is.type === "link" ? is.kind : undefined);
  const linked = (of && look?.several) || look?.icon;
  const isLong = is.type === "text" && is.lines;
  const isStep = is.type === "link" && is.kind === "task";
  const team = ofTeam[ownType(is) ?? "text"];
  const own = team ?? (isStatus(is) ? CircleDot : isLong ? AlignLeft : icons[is.type]);
  const Icon = (isStep ? ListTodo : linked) ?? own ?? Type;
  return <Icon aria-hidden className="size-3.5 shrink-0 text-icon" />;
}

type Entry = {
  name: string;
  label: string;
  is?: FieldType;
  of?: string | undefined;
  /** It is no field: it looks for what they typed, or leads to other fields and back. */
  leads?: "text" | "more" | "back";
};
const row =
  "flex min-h-(--ctl-sm) cursor-pointer items-center gap-2 rounded-md px-2 py-1 outline-none select-none data-highlighted:bg-(--wash-on) max-sm:min-h-11";

/** The fields of a kind of record to choose from, by the names of their cells. */
export function FieldList({
  kind,
  search = "Find a field",
  hide = [],
  only,
  chosen,
  pick,
  pickText,
  onNew,
}: {
  kind: string;
  /** What the field for typing says. */
  search?: string;
  hide?: string[];
  /** Whether a list can be asked about this one. */
  only?: (name: string) => boolean;
  /** The one that it is now. */
  chosen?: string | undefined;
  pick: (name: string) => void;
  /** What they typed is no field, so it is looked for in the names. */
  pickText?: (text: string) => void;
  /** They want a field that is not there, which they may have given a name already. */
  onNew?: ((name: string) => void) | undefined;
}) {
  const { records } = useSource();
  const [text, setText] = useState("");
  /** The cell whose record has the fields that they look at. */
  const [via, setVia] = useState<string>();
  const typed = text.trim();
  const words = typed.toLowerCase().split(/\s+/);
  const all = records
    .cellsOf(kind)
    .filter((name) => !hide.includes(name) && (only?.(name) ?? true))
    .map((name) => ({ name, ...records.column({ kind, column: name })! }));
  const ways = new Map(all.flatMap((one) => (one.via ? [[one.via.name, one.via.label]] : [])));
  const way = via === undefined ? undefined : ways.get(via);
  const entry = ({ name, label, is, of }: (typeof all)[number]) => ({ name, label, is, of });
  function entries(): Entry[] {
    if (typed)
      return all
        .map((one) => entry(one.via ? { ...one, label: `${one.via.label} › ${one.label}` } : one))
        .filter(({ label }) => words.every((word) => label.toLowerCase().includes(word)));
    if (way !== undefined) {
      const back: Entry = { name: "back", label: way, leads: "back" };
      return [back, ...all.filter((one) => one.via?.name === via).map(entry)];
    }
    const more = [...ways].map(([name, label]): Entry => {
      const { is, of } = records.column({ kind, column: name }) ?? {};
      const called = `More about the ${label.toLowerCase()}`;
      return { name, label: called, leads: "more", of, ...(is && { is }) };
    });
    return [...all.filter((one) => !one.via).map(entry), ...more];
  }
  const items = entries();
  if (typed && pickText) items.push({ name: "", label: `Name contains “${typed}”`, leads: "text" });
  const says = way === undefined ? search : `Find in ${way.toLowerCase()}`;
  return (
    <Combobox.Root
      inline
      open
      items={items}
      filter={null}
      value={null}
      autoHighlight={"always" as unknown as boolean}
      inputValue={text}
      onInputValueChange={(next, { reason }) => {
        if (reason === "input-change" || reason === "input-clear") setText(next);
      }}
      onValueChange={(next: Entry | null) => {
        if (!next) return;
        if (!next.leads) return pick(next.name);
        if (next.leads === "text") return pickText?.(typed);
        setVia(next.leads === "more" ? next.name : undefined);
        setText("");
      }}
    >
      <ListSearch>
        <Combobox.Input
          autoFocus
          aria-label={says}
          placeholder={says}
          maxLength={LONGEST}
          className={listSearch}
          onKeyDown={(event) => {
            if (event.key === "Backspace" && !text) setVia(undefined);
            if (event.key !== "Enter" || !typed || items.length || !onNew) return;
            // The form that opens has the keyboard at once, and this press would send it.
            event.preventDefault();
            onNew(typed);
          }}
        />
      </ListSearch>
      <Combobox.Empty className="py-4 text-center text-text-2 empty:hidden">
        Nothing found
      </Combobox.Empty>
      {/* Half a row at the end says that there is more. */}
      <Combobox.List className="max-h-[298px] min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
        {({ name, label, leads, of, is = { type: "text", longest: 200, lines: false } }: Entry) => (
          <Combobox.Item
            key={`${leads ?? ""} ${name}`}
            value={{ name, label, leads }}
            className={cn(row, leads === "back" && "text-text-2")}
          >
            {leads === "back" ? (
              <ChevronLeft aria-hidden className="size-3.5 shrink-0 text-icon" />
            ) : (
              <FieldIcon {...{ is, of }} />
            )}
            <span className="min-w-0 truncate">{label}</span>
            {leads === "more" && (
              <ChevronRight aria-hidden className="ml-auto size-3.5 shrink-0 text-icon" />
            )}
            {!leads && name === chosen && (
              <Check aria-label="Chosen" className="ml-auto size-4 shrink-0" />
            )}
          </Combobox.Item>
        )}
      </Combobox.List>
      {onNew && way === undefined && (
        <div className="mx-1 border-t border-hair py-1">
          <button
            type="button"
            onClick={() => onNew(typed)}
            className="flex min-h-(--ctl-sm) w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left hover:bg-(--wash-hover) max-sm:min-h-11"
          >
            <Plus aria-hidden className="size-3.5 shrink-0 text-icon" />
            <span className="truncate">{typed ? `New field “${typed}”` : "New field"}</span>
          </button>
        </div>
      )}
    </Combobox.Root>
  );
}
