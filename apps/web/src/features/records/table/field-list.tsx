import { Combobox } from "@base-ui/react/combobox";
import {
  AlignLeft,
  AtSign,
  CalendarDays,
  CircleDot,
  Clock,
  Euro,
  Hash,
  Link2,
  ListTodo,
  Check,
  Phone,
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

type Entry = { name: string; label: string; is?: FieldType; of?: string | undefined };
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
}) {
  const { records } = useSource();
  const [text, setText] = useState("");
  const typed = text.trim();
  const words = typed.toLowerCase().split(/\s+/);
  const items: Entry[] = records.cellsOf(kind).flatMap((name) => {
    const { label, is, of } = records.column({ kind, column: name })!;
    const fits = words.every((word) => label.toLowerCase().includes(word));
    return fits && !hide.includes(name) && (only?.(name) ?? true) ? [{ name, label, is, of }] : [];
  });
  if (typed && pickText) items.push({ name: "", label: `Name contains “${typed}”` });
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
        if (next?.name) pick(next.name);
        else if (next) pickText?.(typed);
      }}
    >
      <ListSearch>
        <Combobox.Input
          autoFocus
          aria-label={search}
          placeholder={search}
          maxLength={LONGEST}
          className={listSearch}
        />
      </ListSearch>
      <Combobox.Empty className="py-4 text-center text-text-2 empty:hidden">
        Nothing found
      </Combobox.Empty>
      {/* Half a row at the end says that there is more. */}
      <Combobox.List className="max-h-[298px] min-h-0 scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:hidden">
        {({ name, label, is = { type: "text", longest: 200, lines: false }, of }: Entry) => (
          <Combobox.Item key={name} value={{ name, label }} className={row}>
            <FieldIcon {...{ is, of }} />
            <span className="min-w-0 truncate">{label}</span>
            {!!name && name === chosen && (
              <Check aria-label="Chosen" className="ml-auto size-4 shrink-0" />
            )}
          </Combobox.Item>
        )}
      </Combobox.List>
    </Combobox.Root>
  );
}
