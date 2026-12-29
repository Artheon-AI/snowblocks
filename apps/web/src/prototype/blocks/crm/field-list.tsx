// PROTOTYPE ONLY. The fields of a kind of record to choose from: its own, a list's, and those of
// the company or contact it belongs to. Columns, filters and sorting pick from it.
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
  Phone,
  Plus,
  SignalHigh,
  SquareCheck,
  Star,
  Tags,
  Tag,
  Type,
  UserRound,
  Users,
  Building2,
  type LucideIcon,
} from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../../ui/command";
import { KIND_NAME, type Data, type Field, type FieldType, type Kind } from "./model";
import { fieldAt, fieldsOf } from "./schema";

const ICONS: Record<FieldType, LucideIcon> = {
  text: Type,
  long: AlignLeft,
  number: Hash,
  money: Euro,
  value: Euro,
  date: CalendarDays,
  select: Tag,
  multi: Tags,
  status: CircleDot,
  user: UserRound,
  record: Building2,
  records: Users,
  email: AtSign,
  phone: Phone,
  link: Link2,
  check: SquareCheck,
  rating: Star,
  strength: SignalHigh,
  step: ListTodo,
  days: Clock,
};
/** What kind of value a field holds. */
export function FieldIcon({ field, className }: { field: Field; className?: string }) {
  const Icon = ICONS[field.type];
  return <Icon aria-hidden className={cn("size-3.5 shrink-0 text-icon", className)} />;
}

/** Every path somebody can show, filter or sort by. */
export function pathsOf(data: Data, kind: Kind, listId?: string): { path: string; field: Field }[] {
  const list = listId ? data.lists[listId] : undefined;
  const paths = [
    ...(list
      ? ["list.stage", ...list.fields.map((field) => `list.${field.id}`), "list.added"]
      : []),
    ...fieldsOf(data, kind).map((field) => field.id),
    // One step further, to the company.
    ...fieldsOf(data, kind)
      .filter((field) => field.type === "record")
      .flatMap((via) =>
        fieldsOf(data, via.to ?? "company")
          .filter((field) => field.id !== "name")
          .map((field) => `${via.id}.${field.id}`),
      ),
  ];
  return paths.flatMap((path) => {
    const field = fieldAt(data, kind, path, listId);
    return field ? [{ path, field }] : [];
  });
}

const ITEM = "min-h-(--ctl-sm) rounded-md py-1";

export function FieldList({
  data,
  kind,
  listId,
  hide = [],
  chosen,
  onPick,
  onNew,
  onText,
  placeholder = "Find a field",
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  hide?: string[];
  /** The one it is now, which has a tick. */
  chosen?: string | undefined;
  onPick: (path: string) => void;
  /** Adds "New field" under the others. */
  onNew?: ((name: string) => void) | undefined;
  /** What was typed is no field, so it is looked for in the names. */
  onText?: ((text: string) => void) | undefined;
  placeholder?: string;
}) {
  const [typed, setTyped] = useState("");
  const [via, setVia] = useState<string | null>(null);
  const paths = useMemo(
    () => pathsOf(data, kind, listId).filter(({ path }) => !hide.includes(path)),
    [data, kind, listId, hide],
  );
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = ({ field }: { field: Field }) =>
    words.every((word) => field.name.toLowerCase().includes(word));
  const ofList = paths.filter(({ path }) => path.startsWith("list."));
  const near = paths.filter(({ path }) => !path.includes("."));
  const far = paths.filter(({ path }) => path.includes(".") && !path.startsWith("list."));
  const ways = fieldsOf(data, kind).filter(
    (field) => field.type === "record" && far.some(({ path }) => path.startsWith(`${field.id}.`)),
  );
  const open = ways.find((field) => field.id === via);
  const line = (entry: { path: string; field: Field }, name = entry.field.name) => (
    <CommandItem
      key={entry.path}
      value={entry.path}
      data-checked={entry.path === chosen}
      onSelect={() => onPick(entry.path)}
      className={ITEM}
    >
      <FieldIcon field={entry.field} />
      <span className="truncate">{name}</span>
    </CommandItem>
  );
  const one = `${KIND_NAME[kind].one.charAt(0).toUpperCase()}${KIND_NAME[kind].one.slice(1)}`;
  const shown = words.length > 0 ? paths.filter(fits) : [];
  return (
    <Command key={via ?? ""} shouldFilter={false} loop className="p-0">
      <CommandInput
        autoFocus
        value={typed}
        onValueChange={setTyped}
        placeholder={open ? `Find in ${open.name}` : placeholder}
        onKeyDown={(event) => {
          if (event.key === "Backspace" && typed === "" && open) setVia(null);
        }}
      />
      <CommandList className="max-h-80">
        <CommandEmpty className={cn("py-4 text-text-2", (onNew || onText) && "hidden")}>
          Nothing found
        </CommandEmpty>
        {words.length > 0 ? (
          <CommandGroup>
            {shown.map((entry) => line(entry))}
            {onText && (
              <CommandItem value="text" onSelect={() => onText(typed.trim())} className={ITEM}>
                <Type className="size-3.5 text-icon" />
                <span className="truncate">Name contains “{typed.trim()}”</span>
              </CommandItem>
            )}
          </CommandGroup>
        ) : open ? (
          <CommandGroup>
            <CommandItem
              value="back"
              onSelect={() => setVia(null)}
              className={cn(ITEM, "text-text-2")}
            >
              <ChevronLeft className="size-3.5" />
              {open.name}
            </CommandItem>
            {far
              .filter(({ path }) => path.startsWith(`${open.id}.`))
              .map((entry) => line(entry, entry.field.name.replace(/^.* › /, "")))}
          </CommandGroup>
        ) : (
          <>
            {ofList.length > 0 && (
              <CommandGroup heading="Only in this list">
                {ofList.map((entry) => line(entry))}
              </CommandGroup>
            )}
            <CommandGroup {...(listId ? { heading: one } : {})}>
              {near.map((entry) => line(entry))}
              {ways.map((way) => (
                <CommandItem
                  key={`via-${way.id}`}
                  value={`via-${way.id}`}
                  onSelect={() => {
                    setVia(way.id);
                    setTyped("");
                  }}
                  className={ITEM}
                >
                  <FieldIcon field={way} />
                  <span className="truncate">More about the {way.name.toLowerCase()}</span>
                  <CommandShortcut>
                    <ChevronRight className="size-3.5 text-icon" />
                  </CommandShortcut>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        )}
      </CommandList>
      {onNew && !open && (
        <div data-changes className="mt-1 border-t border-hair pt-1">
          <button
            type="button"
            onClick={() => onNew(typed.trim())}
            className="flex min-h-(--ctl-sm) w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
          >
            <Plus className="size-3.5 text-icon" aria-hidden />
            <span className="truncate">
              {typed.trim() ? `New field “${typed.trim()}”` : "New field"}
            </span>
          </button>
        </div>
      )}
    </Command>
  );
}
