// PROTOTYPE ONLY. Who a new deal is with. Unlike a cell, it can hold a name that is in the CRM only
// once the deal is saved.
import { Building2, UserRound } from "lucide-react";
import { useId, useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { RecordMark, SelectChevron } from "./marks";
import { recordIn, recordsOf, useCrm, type Data, type Kind } from "./model";
import { companiesOf } from "./many";
import { isRef, nameIn } from "./new-deal";
import { Pick, type Choice } from "./pickers";

export function whoMark(data: Data, who: string, kind: Kind) {
  const rec = isRef(who) ? recordIn(data, who) : undefined;
  if (rec) return <RecordMark rec={rec} />;
  const Icon = kind === "company" ? Building2 : UserRound;
  return (
    <span className="grid size-5 shrink-0 place-items-center text-icon">
      <Icon className="size-3.5" />
    </span>
  );
}

export function useWho(kind: "company" | "person", company?: string): Choice[] {
  const data = useCrm();
  return useMemo(
    () =>
      recordsOf(data, kind)
        .map((rec) => ({
          id: rec.ref,
          name: rec.name,
          mark: <RecordMark rec={rec} />,
          note: kind === "person" ? nameIn(data, String(rec.values.company ?? "")) : "",
          near: company !== undefined && companiesOf(rec).includes(company),
        }))
        .sort((a, b) => Number(b.near) - Number(a.near) || a.name.localeCompare(b.name))
        .map(({ near: _near, ...choice }) => choice),
    [data, kind, company],
  );
}

export function WhoField({
  kind,
  value,
  onChange,
  company,
  error,
}: {
  kind: "company" | "person";
  value: string[];
  onChange: (value: string[]) => void;
  /** Its contacts stand first. */
  company?: string | undefined;
  error?: string | false | undefined;
}) {
  const data = useCrm();
  const id = useId();
  const [open, setOpen] = useState(false);
  const many = kind === "person";
  const known = useWho(kind, company);
  const choices = [
    ...value
      .filter((one) => !isRef(one))
      .map((name) => ({ id: name, name, mark: whoMark(data, name, kind), note: "New" })),
    ...known,
  ];
  const [first] = value;
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-(--space-1-5)">
      <span id={id} className="font-medium">
        {many ? "Contacts" : "Company"}
      </span>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-labelledby={id}
              aria-describedby={error ? `${id}-help` : undefined}
              className={cn(
                "flex h-(--ctl) min-w-0 items-center gap-2 rounded-lg border border-hair-2 bg-card pr-2 pl-2.5 text-left shadow-(--sh-card) outline-none hover:bg-(--card-hover) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid",
                error && "border-destructive",
              )}
            />
          }
        >
          {first ? (
            <span className="flex min-w-0 flex-1 items-center gap-1.5">
              {whoMark(data, first, kind)}
              <span className="truncate">{nameIn(data, first)}</span>
              {!isRef(first) && <span className="shrink-0 text-text-3">New</span>}
              {value.length > 1 && (
                <span className="shrink-0 text-text-3">+{value.length - 1}</span>
              )}
            </span>
          ) : (
            <span className="flex-1 truncate text-faint">Find or add</span>
          )}
          <SelectChevron />
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--anchor-width) min-w-64 p-1">
          <Pick
            search
            many={many}
            choices={choices}
            value={value}
            placeholder={many ? "Find or add a contact" : "Find or add a company"}
            create={{ label: many ? "New contact" : "New company", run: (name) => name }}
            clear={many ? undefined : "No company"}
            onPick={(ids) => {
              onChange(ids);
              if (!many) setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      {error && (
        <p id={`${id}-help`} role="alert" className="text-destructive">
          {error}
        </p>
      )}
    </div>
  );
}
