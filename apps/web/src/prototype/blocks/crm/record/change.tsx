// PROTOTYPE ONLY. One change in words: who changed what from what to what, and the way back. A run
// of them is one line that opens.
import { ChevronRight, Undo2 } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { told } from "../actions";
import { fullDate, whenLabel } from "../dates";
import { valueOf } from "../derive";
import { Actor, RecordLink, whoName } from "../marks";
import { KIND_NAME, recordIn, same, undoEntry, type Data, type Entry, type Rec } from "../model";
import { fieldAt } from "../schema";
import { textOf } from "../values";

function whatIt(data: Data, entry: Entry, it: ReactNode): ReactNode {
  const rec = data.records[entry.ref];
  switch (entry.what) {
    case "created":
      return entry.who.type === "import" ? <>brought {it} in</> : <>added {it}</>;
    case "deleted":
      return <>moved {it} to the trash</>;
    case "restored":
      return <>brought {it} back from the trash</>;
    case "merged":
      return (
        <>
          merged {entry.text ?? "another record"} into {it}
        </>
      );
    case "listed":
      return (
        <>
          added {it} to {entry.text ?? "a list"}
        </>
      );
    case "unlisted":
      return (
        <>
          took {it} out of {entry.text ?? "a list"}
        </>
      );
    case "block":
      return entry.text;
    case "changed": {
      const field = rec && entry.field ? fieldAt(data, rec.kind, entry.field) : undefined;
      if (!field) return "changed a field that is gone";
      const [from, to] = [textOf(data, field, entry.from), textOf(data, field, entry.to)];
      const name = entry.field === "name" ? "name" : field.name.toLowerCase();
      if (!to) return `emptied the ${name}${from ? `, which was ${from}` : ""}`;
      return (
        <>
          {entry.field === "stage"
            ? "moved the stage"
            : from
              ? `changed the ${name}`
              : `set the ${name}`}
          {from && ` from ${from}`} to <span className="text-foreground">{to}</span>
        </>
      );
    }
  }
}

export function Sentence({ data, rec, entry }: { data: Data; rec: Rec; entry: Entry }) {
  // On the page of a company, a contact or a deal of it is named.
  const name = entry.ref === rec.ref ? undefined : recordIn(data, entry.ref)?.name;
  const other = name && (
    <RecordLink to={entry.ref} mark={false} className="inline align-baseline text-foreground" />
  );
  const joined = entry.what === "changed" ? "of" : entry.what === "block" ? "for" : undefined;
  return (
    <>
      <span className={cn(entry.undone && "line-through decoration-text-3")}>
        <b>{whoName(entry.who)}</b>{" "}
        {whatIt(data, entry, other || `this ${KIND_NAME[rec.kind].one}`)}
        {other && joined && !entry.text?.includes(name) && (
          <>
            {" "}
            {joined} {other}
          </>
        )}
      </span>
      {entry.undone && (
        <span className="text-text-3">
          {" "}
          Undone{entry.undoneBy ? ` by ${whoName(entry.undoneBy)}` : ""}
        </span>
      )}
    </>
  );
}

/** Only what still says the same can go back on its own. */
export function Back({ data, entry, className }: { data: Data; entry: Entry; className?: string }) {
  const rec = data.records[entry.ref];
  if (entry.what !== "changed" || entry.undone || !entry.field || !rec) return null;
  if (!same(valueOf(data, { key: rec.ref, rec }, entry.field), entry.to)) return null;
  return (
    <button
      type="button"
      onClick={() => {
        const commit = undoEntry(entry.id);
        const field = fieldAt(data, rec.kind, entry.field ?? "");
        if (commit) told(`${field?.name ?? "The field"} is back to what it was`, commit);
      }}
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-sm text-xs text-text-2 opacity-0 outline-none group-hover/item:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:opacity-100",
        className,
      )}
    >
      <Undo2 className="size-3" />
      Undo
    </button>
  );
}

const list = (names: string[]) =>
  names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`;

/** "Jonas Weber changed the owner, the value and 2 more", which opens into each of them. */
export function Run({ data, rec, entries }: { data: Data; rec: Rec; entries: Entry[] }) {
  const [open, setOpen] = useState(false);
  const who = [...new Set(entries.map((entry) => whoName(entry.who)))];
  const fields = [
    ...new Set(
      entries.map((entry) => {
        const about = data.records[entry.ref];
        const field =
          about && entry.field ? fieldAt(data, about.kind, entry.field)?.name.toLowerCase() : "";
        return entry.what === "changed"
          ? (field ?? "")
          : entry.what === "listed" || entry.what === "unlisted"
            ? "lists"
            : "";
      }),
    ),
  ].filter(Boolean);
  const named =
    fields.length > 3 ? [...fields.slice(0, 2), `${String(fields.length - 2)} more`] : fields;
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="group/run flex min-w-0 items-baseline gap-1 self-start rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="min-w-0 group-hover/run:text-foreground">
          <b>{who.length > 2 ? `${who[0] ?? ""} and others` : list(who)}</b> made {entries.length}{" "}
          changes{named.length > 0 && `: ${list(named)}`}
        </span>
        <ChevronRight
          aria-hidden
          className={cn("size-3 shrink-0 self-center text-icon", open && "rotate-90")}
        />
      </button>
      {open && (
        <ul className="flex flex-col gap-1.5 py-1">
          {entries.map((entry) => (
            <li key={entry.id} className="group/item flex items-baseline gap-2">
              <span className="self-start">
                <Actor who={entry.who} />
              </span>
              <span className="min-w-0 flex-1">
                <Sentence data={data} rec={rec} entry={entry} />
              </span>
              <Back data={data} entry={entry} />
              <time
                dateTime={entry.at}
                title={fullDate(entry.at)}
                className="shrink-0 text-xs text-text-3 tabular-nums"
              >
                {whenLabel(entry.at)}
              </time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
