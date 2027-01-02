import { useLayoutEffect, useRef, useState } from "react";

import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { FieldPopover, mayClose } from "@/features/records/fields/field-form";
import { GoneLine } from "@/features/records/fields/gone-line";
import { FieldLine, PartLine } from "@/features/records/field-line";
import { useSource } from "@/features/records/source";
import { goOnHere } from "@/lib/focus";
import type { RecordKind } from "@/lib/place";
import type { Field } from "@/sync/records/types";
import { useOpen, useSeen } from "@/sync/records/use-records";
import { BorrowedLine } from "./borrowed-line";
import { recordKinds } from "./kinds";

const quiet = "rounded-sm py-1 text-text-3 hover:text-foreground max-sm:min-h-11";
/** Everything that a record says, each changed where it stands. */
export function Details({ kind, id, fields }: { kind: RecordKind; id: string; fields: Field[] }) {
  const { records, canEdit } = useSource();
  const [isMaking, make] = useState(false);
  /** Those that somebody made here. They stay in sight while they are empty. */
  const [added, setAdded] = useState<string[]>([]);
  const { shows, above = [], told = [], leads = [] } = recordKinds[kind];
  const seen = useSeen(records, id)!;
  const open = useOpen(records, id);
  const [all, setAll] = useState(false);
  const section = useRef<HTMLElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const last = useRef<Element>(null);
  // The name and the main one of several stand elsewhere: at the top, and as the first of them.
  const listed = fields.filter(
    ({ field, type }) => type !== "main" && field !== "name" && !above.includes(field),
  );
  // What it has from another record, such as the status of a company, stands behind the owner.
  const isBorrowed = ({ field }: Field) => !!records.borrows({ kind, column: field });
  const own = listed.filter((one) => !isBorrowed(one));
  const owner = own.findIndex(({ field }) => field === "owner");
  own.splice(owner < 0 ? own.length : owner + 1, 0, ...listed.filter(isBorrowed));
  const columnOf = (column: string) => records.column({ kind, column })!;
  const isFilled = ({ field }: Field) => columnOf(field).read(seen) !== "";
  /** Something in it is not saved, so it stays where somebody can see it. */
  const isOpen = ({ field }: Field) =>
    open.some(({ column }) => column === field || columnOf(column).of === field);
  /** Nobody can fill it in now, so it is no empty field: only a lost deal says why it was lost. */
  const isNone = (one: Field) =>
    !!records.barred({ kind, id, column: one.field }) ||
    (!isFilled(one) && (one.made || told.includes(one.field)));
  const known = own.filter((one) => isOpen(one) || !isNone(one));
  // A borrowed one shows by itself once there is one.
  const empty = known.filter(
    (one) =>
      ![...shows, ...added].includes(one.field) &&
      !isFilled(one) &&
      !isOpen(one) &&
      !isBorrowed(one),
  );
  const shown = all ? known : known.filter((one) => !empty.includes(one));
  /** Somebody typed there, and the field is deleted since. */
  const lost = open.filter((at) => !records.column(at));
  const lines = [...shown.map(({ field }) => field), ...lost.map(({ column }) => column)].join(" ");
  // A field that was just emptied folds, with the button in it that had the keyboard.
  useLayoutEffect(() => {
    if (last.current?.isConnected !== false) return;
    last.current = null;
    goOnHere(more.current ?? section.current);
  }, [lines]);
  return (
    <section
      ref={section}
      tabIndex={-1}
      aria-label="Details"
      onFocus={({ target }) => (last.current = target)}
      className="flex min-w-0 flex-col gap-1 outline-none"
    >
      <h3 className="flex h-6 items-center font-semibold">Details</h3>
      <dl className="-mr-2 flex flex-col gap-px">
        {leads.map((column) => (
          <PartLine key={column} at={{ kind, id, column }} />
        ))}
        {shown.map((one) => {
          const Line = isBorrowed(one) ? BorrowedLine : FieldLine;
          return <Line key={one.field} at={{ kind, id, column: one.field }} />;
        })}
        {lost.map((at) => (
          <GoneLine key={at.column} at={at} />
        ))}
      </dl>
      <div className="flex flex-wrap gap-x-(--space-4) empty:hidden">
        {(empty.length > 0 || all) && (
          <button
            ref={more}
            type="button"
            aria-expanded={all}
            onClick={() => setAll(!all)}
            className={quiet}
          >
            {all
              ? "Hide empty fields"
              : `${String(empty.length)} empty ${empty.length === 1 ? "field" : "fields"}`}
          </button>
        )}
        {canEdit && (
          <Popover
            open={isMaking}
            onOpenChange={(open, how) => (open || mayClose(how)) && make(open)}
          >
            <PopoverTrigger className={quiet}>New field</PopoverTrigger>
            <FieldPopover
              {...{ kind }}
              done={(name) => {
                setAdded([...added, name]);
                make(false);
              }}
              cancel={() => make(false)}
            />
          </Popover>
        )}
      </div>
    </section>
  );
}
