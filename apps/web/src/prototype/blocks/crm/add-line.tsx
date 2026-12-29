// PROTOTYPE ONLY. The line under the last row of a table. A name, a website or an email address and
// Enter make a record, and the line is ready for the next one.
import { Plus } from "lucide-react";
import { useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { openRecord } from "../../nav";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { twinOf } from "./duplicates";
import { RecordMark } from "./marks";
import {
  addToList,
  createMany,
  createRecord,
  KIND_NAME,
  recordsOf,
  useCrm,
  type CrmList,
  type Kind,
  type Value,
} from "./model";
import { companyDomain, domainIn, emailIn, nameOfDomain, nameOfEmail } from "./naming";
import { PickRecord } from "./pickers";

/** What one typed line means: a name with whatever stands beside it. */
export function readRecord(
  kind: Kind,
  line: string,
): { name: string; values: Record<string, Value> } | undefined {
  const said = line.trim();
  if (!said) return undefined;
  const email = kind === "person" ? emailIn(said) : undefined;
  if (email) {
    const name =
      said
        .replace(email, "")
        .replace(/[<>,;"]/g, " ")
        .trim() || nameOfEmail(email);
    return { name, values: { email } };
  }
  const domain = kind === "company" ? domainIn(said) : undefined;
  return domain ? { name: nameOfDomain(domain), values: { domain } } : { name: said, values: {} };
}

const LINE =
  "sticky left-0 flex h-(--line-h) w-fit min-w-60 items-center gap-2 rounded-md px-3 text-left text-text-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset max-sm:h-14 max-sm:px-5";

export function AddLine({ kind, values }: { kind: Kind; values: Record<string, Value> }) {
  const data = useCrm();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const { one } = KIND_NAME[kind];
  const read = readRecord(kind, text);
  // Only an address or a website says for sure that it is there. A name may be somebody else's.
  const found = read && twinOf(data, kind, read.name, read.values);
  const twin = found?.sure ? found.rec : undefined;
  const add = () => {
    if (!read || twin) return;
    const domain = companyDomain(String(read.values.email ?? ""));
    const company =
      domain && recordsOf(data, "company").find((rec) => rec.values.domain === domain);
    if (domain && !company)
      // Somebody from a company nobody knows yet brings it along.
      createMany(`Added ${read.name}`, [
        { kind: "company", name: nameOfDomain(domain), values: { domain } },
        { kind, name: read.name, values: { ...values, ...read.values, company: "#0" } },
      ]);
    else
      createRecord({
        kind,
        name: read.name,
        values: { ...values, ...read.values, ...(company ? { company: company.ref } : {}) },
      });
    setText("");
  };
  if (!open)
    return (
      <button data-changes type="button" data-own="" onClick={() => setOpen(true)} className={LINE}>
        <Plus className="size-4 text-icon" />
        New {one}
      </button>
    );
  return (
    <div data-own="" className={cn(LINE, "w-full max-w-xl hover:text-text-3")}>
      <Plus className="size-4 shrink-0 text-icon" />
      <input
        ref={input}
        autoFocus
        value={text}
        aria-label={`New ${one}`}
        placeholder={
          kind === "company"
            ? "Name or website"
            : kind === "person"
              ? "Name or email address"
              : "Name"
        }
        onChange={(event) => setText(event.target.value)}
        onBlur={() => !text.trim() && setOpen(false)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            add();
          } else if (event.key === "Escape") {
            event.stopPropagation();
            setText("");
            setOpen(false);
          }
        }}
        className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-faint"
      />
      {found && (
        <button
          type="button"
          // Beside the list, so that what is typed here stays.
          onClick={() => openRecord(found.rec.ref, { beside: true })}
          className="flex min-w-0 shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-text-2 outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
        >
          <RecordMark rec={found.rec} />
          <span className="truncate">{found.sure ? "Already here" : "Might be the same"}</span>
          <span className="font-medium text-foreground">Open</span>
        </button>
      )}
      {!twin && read && (
        <button
          type="button"
          onClick={() => {
            add();
            input.current?.focus();
          }}
          className="shrink-0 rounded-md px-2 py-1 font-medium text-foreground outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring"
        >
          Add {read.name === text.trim() ? "" : read.name}
        </button>
      )}
    </div>
  );
}

/** The same line in a list, which chooses among what the CRM has. */
export function AddToListLine({ list }: { list: CrmList }) {
  const has = list.entries.map((entry) => entry.ref);
  const { one } = KIND_NAME[list.of];
  return (
    <Popover>
      <PopoverTrigger render={<button type="button" data-own="" className={LINE} />}>
        <Plus className="size-4 text-icon" />
        Add a {one}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        <PickRecord
          kind={list.of}
          many
          value={has}
          onPick={(refs) => {
            const added = refs.filter((ref) => !has.includes(ref));
            if (added.length > 0) addToList(list.id, added);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
