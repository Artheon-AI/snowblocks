// PROTOTYPE ONLY. Where one column of a file goes: a field, a part of the name, a field that is
// made for it, or nowhere.
import { CircleSlash, UserRound } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { typeName } from "../field-form";
import { FieldIcon, FieldList, pathsOf } from "../field-list";
import { SelectChevron } from "../marks";
import type { Data, Field, Kind } from "../model";
import { fieldAt } from "../schema";
import { canImport, FIRST, LAST } from "./read";

const LINE =
  "flex min-h-(--ctl-sm) w-full items-center gap-2 rounded-md px-2 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

export function Target({
  data,
  kind,
  listId,
  column,
  path,
  taken,
  fresh,
  onPick,
  onNew,
}: {
  data: Data;
  kind: Kind;
  listId?: string | undefined;
  column: string;
  path: string | null;
  /** Fields that other columns go to. */
  taken: string[];
  /** The field that was made for this column. */
  fresh: Field | undefined;
  onPick: (path: string | null) => void;
  onNew: () => void;
}) {
  const [open, setOpen] = useState(false);
  const field = fresh ?? (path ? fieldAt(data, kind, path, listId) : undefined);
  const pick = (next: string | null) => {
    onPick(next);
    setOpen(false);
  };
  const part = path === FIRST ? "First name" : path === LAST ? "Last name" : undefined;
  let said: ReactNode = "Left out";
  if (part)
    said = (
      <>
        <UserRound className="size-3.5 shrink-0 text-icon" />
        <span className="truncate">{part}</span>
      </>
    );
  else if (field)
    said = (
      <>
        <FieldIcon field={field} />
        <span className="truncate">
          {path === "name" ? "Name" : field.name}
          {path?.startsWith("list.") && <span className="text-text-2">, in the list</span>}
        </span>
        {fresh && <span className="shrink-0 text-xs text-text-2">New, {typeName(field)}</span>}
      </>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            aria-label={`${column} goes to`}
            className={cn(
              "flex h-(--ctl-sm) w-full min-w-0 items-center gap-2 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left shadow-(--sh-card) outline-none hover:bg-(--card-hover) focus-visible:ring-2 focus-visible:ring-ring",
              !field && !part && "border-dashed bg-transparent text-text-2 shadow-none",
            )}
          />
        }
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">{said}</span>
        <SelectChevron />
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64 gap-0 p-1">
        <div className="mb-1 border-b border-hair pb-1">
          {(path || fresh) && (
            <button type="button" className={LINE} onClick={() => pick(null)}>
              <CircleSlash className="size-3.5 text-icon" />
              Leave it out
            </button>
          )}
          {kind === "person" &&
            [
              { id: FIRST, name: "First name" },
              { id: LAST, name: "Last name" },
            ].map((one) =>
              one.id === path ? null : (
                <button key={one.id} type="button" className={LINE} onClick={() => pick(one.id)}>
                  <UserRound className="size-3.5 text-icon" />
                  {one.name}
                </button>
              ),
            )}
        </div>
        <FieldList
          data={data}
          kind={kind}
          listId={listId}
          hide={pathsOf(data, kind, listId)
            .filter(
              ({ path: one, field: known }) =>
                !canImport(known) ||
                taken.includes(one) ||
                (one.includes(".") && !one.startsWith("list.")),
            )
            .map((one) => one.path)}
          onPick={pick}
          onNew={() => {
            onNew();
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
