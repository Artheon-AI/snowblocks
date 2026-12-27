// PROTOTYPE ONLY. What a note, a task or a call is about: contacts, companies and deals together,
// each a small chip that opens the record, and one search for all three.
import { Plus, X } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { RecordLink, RecordMark } from "./marks";
import { recordIn, recordsOf, useCrm, type Kind, type Ref } from "./model";
import { Pick } from "./pickers";

const ALL: Kind[] = ["company", "deal", "person"];
const WORD: Record<Kind, string> = { company: "Company", deal: "Deal", person: "Contact" };

/** One search over every kind of record. */
export function PickAny({
  value,
  kinds = ALL,
  near = [],
  onPick,
}: {
  value: Ref[];
  kinds?: Kind[];
  /** These stand first, such as the contacts of the deal. */
  near?: Ref[];
  onPick: (ref: Ref) => void;
}) {
  const data = useCrm();
  const choices = useMemo(
    () =>
      kinds
        .flatMap((kind) => recordsOf(data, kind))
        .filter((rec) => !value.includes(rec.ref))
        .sort(
          (a, b) =>
            Number(near.includes(b.ref)) - Number(near.includes(a.ref)) ||
            a.name.localeCompare(b.name),
        )
        .map((rec) => ({
          id: rec.ref,
          name: rec.name,
          mark: <RecordMark rec={rec} />,
          note:
            rec.kind === "person"
              ? (recordIn(data, String(rec.values.company ?? ""))?.name ?? WORD.person)
              : kinds.length > 1
                ? WORD[rec.kind]
                : "",
        })),
    [data, kinds, value, near],
  );
  return (
    <Pick
      search
      placeholder={kinds.length === 1 ? "Find a contact" : "Find a contact, company or deal"}
      choices={choices}
      value={[]}
      onPick={([ref]) => ref && onPick(ref)}
    />
  );
}

export function AddAbout({
  value,
  kinds,
  near,
  onPick,
  children,
  className,
  label = "Add a contact, company or deal",
}: {
  value: Ref[];
  kinds?: Kind[];
  near?: Ref[];
  onPick: (ref: Ref) => void;
  children?: ReactNode;
  className?: string;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            data-changes
            type="button"
            aria-label={label}
            title={label}
            onClick={(event) => event.stopPropagation()}
            className={cn(
              "flex h-(--ctl-xs) shrink-0 items-center gap-1 rounded-md px-1 text-text-3 outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)",
              className,
            )}
          />
        }
      >
        <Plus className="size-3.5" />
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        <PickAny
          value={value}
          {...(kinds ? { kinds } : {})}
          {...(near ? { near } : {})}
          onPick={(ref) => {
            onPick(ref);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

/** The chips themselves, with the way to add one. */
export function About({
  value,
  onChange,
  kinds,
  near,
  empty = "Add a contact, company or deal",
  className,
}: {
  value: Ref[];
  onChange: (refs: Ref[]) => void;
  kinds?: Kind[];
  near?: Ref[];
  /** The words of the plus while there is nothing. */
  empty?: string;
  className?: string;
}) {
  return (
    <span className={cn("flex min-w-0 flex-wrap items-center gap-1", className)}>
      {value.map((ref) => (
        <span
          key={ref}
          className="group/chip flex h-(--ctl-xs) max-w-56 min-w-0 items-center rounded-md bg-(--wash-on) pl-1.5"
        >
          <RecordLink to={ref} />
          <button
            data-changes
            type="button"
            aria-label="Take it off"
            title="Take it off"
            onClick={() => onChange(value.filter((one) => one !== ref))}
            className="grid h-full w-5 shrink-0 place-items-center rounded-md text-icon outline-none hover:text-foreground max-sm:w-9 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="size-3" />
          </button>
        </span>
      ))}
      <AddAbout
        value={value}
        {...(kinds ? { kinds } : {})}
        {...(near ? { near } : {})}
        label={empty}
        onPick={(ref) => onChange([...value, ref])}
      >
        {value.length === 0 && <span className="pr-1">{empty}</span>}
      </AddAbout>
    </span>
  );
}
