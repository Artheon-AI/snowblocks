import { ChevronRight } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { called, PersonPicture } from "@/components/person";
import { Button } from "@/components/ui/button";
import { time } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { About, Change } from "@/sync/records/types";
import { isOver } from "@/sync/records/acts";
import { useActs, useFields, useSeen, useShown, useTimeline } from "@/sync/records/use-records";
import { earlierIn, namedIn, partsOf, whatOf, type Earlier, type Part } from "./changes";
import { Did, isLong, Listed, Named, Said, Saved, Whole } from "./sentence";
import { personIn, useSource, wordsOf } from "./source";

const midnight = (at: Date) => new Date(at).setHours(0, 0, 0, 0);
/** "Today", "Monday 14 December" or "9 November 2026", for whoever looks. */
function dayOf(at: Date) {
  const nights = Math.round((midnight(new Date()) - midnight(at)) / 86_400_000);
  if (nights === 0) return "Today";
  if (nights === 1) return "Yesterday";
  const form = { day: "numeric", month: "long" } as const;
  if (nights > 0 && nights < 7) return at.toLocaleDateString("en-GB", { weekday: "long", ...form });
  return at.toLocaleDateString("en-GB", { ...form, year: "numeric" });
}

/** What happened, the newest first: to a record, to some of its fields, in a run or everywhere. */
export function Activity({
  about,
  empty,
  restored,
}: {
  about: About;
  empty: string;
  /** Somebody put back a value of the fields that it is about. */
  restored?: () => void;
}) {
  const { records } = useSource();
  const { timeline, entries, hasMore, isReading, failed } = useTimeline(records, about);
  const known = useMemo(
    // A newer server can tell of something that this version does not know.
    () => entries?.filter(({ entry }) => entry === "change" || entry === "save") ?? [],
    [entries],
  );
  useShown(
    records,
    useMemo(() => [...new Set(known.flatMap(namedIn))], [known]),
  );
  const [asked, setAsked] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const isAtEnd = asked && !hasMore;
  // The button that had the keyboard is gone.
  useEffect(() => {
    if (isAtEnd && document.activeElement === document.body)
      list.current?.focus({ preventScroll: true });
  }, [isAtEnd]);
  if (!entries)
    return failed ? (
      <div role="alert" className="flex flex-col items-start gap-2">
        <p className="text-text-2">Could not load this.</p>
        <Button variant="outline" className="max-sm:h-11" onClick={timeline.retry}>
          Retry
        </Button>
      </div>
    ) : (
      <p role="status" className="text-text-3">
        Loading…
      </p>
    );
  if (!known.length && !hasMore) return <p className="text-pretty text-text-2">{empty}</p>;
  const dayAt = (at: number) => known[at] && dayOf(new Date(known[at].at));
  return (
    <div className="flex min-w-0 flex-col">
      <ol ref={list} tabIndex={-1} aria-label="Activity" className="flex flex-col outline-none">
        {known.map((entry, at) => {
          const day = dayAt(at);
          const joins = dayAt(at + 1) === day;
          return (
            <li key={`${entry.id} ${entry.entry === "change" ? entry.record_id : ""}`}>
              {dayAt(at - 1) !== day && (
                <h4 className={cn("pb-2 text-xs font-medium text-text-2", at > 0 && "pt-2")}>
                  {day}
                </h4>
              )}
              <Entry {...{ entry, about, joins, restored }} />
            </li>
          );
        })}
      </ol>
      {hasMore && (
        <Button
          variant="outline"
          className="self-start max-sm:h-11"
          aria-disabled={isReading}
          onClick={() => {
            setAsked(true);
            if (!isReading) void timeline.older();
          }}
        >
          {isReading ? "Loading…" : "Show older"}
        </Button>
      )}
      {asked && failed && (
        <p role="alert" className="pt-2 text-text-2">
          Could not load more. Try again.
        </p>
      )}
    </div>
  );
}

/** One entry: who did it, what they did and when, and what can be done about it. */
function Entry({
  entry,
  about,
  joins,
  restored,
}: {
  entry: Change;
  about: About;
  joins: boolean;
  restored: (() => void) | undefined;
}) {
  const { canEdit } = useSource();
  // Nobody brings back who was erased.
  const isErased = entry.entry === "change" && entry.what === "erased";
  return (
    <div className={cn("relative flex gap-3 pb-4", isGone(entry) && "[&_p_*]:text-text-2")}>
      {joins && (
        <span
          aria-hidden
          className="absolute top-6 bottom-0 left-2.5 w-px -translate-x-1/2 bg-hair"
        />
      )}
      <Face entry={entry} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        {entry.entry === "save" ? (
          <Line entry={entry}>
            <Saved entry={entry} />
          </Line>
        ) : (
          <Changed {...{ entry, about }} />
        )}
        {canEdit && entry.entry === "change" && about.fields && (
          <Restore {...{ entry, restored }} fields={about.fields} />
        )}
        {canEdit && !about.fields && entry.in_force && entry.count > 0 && !isErased && (
          <Undo entry={entry} />
        )}
      </div>
    </div>
  );
}
/** Whether nothing is left of it. */
const isGone = (entry: Change) => !entry.in_force && !entry.stayed;

const below = "-ml-2 self-start text-text-2 max-sm:h-11";
function Undo({ entry }: { entry: Change }) {
  const { records } = useSource();
  const kind = entry.entry === "change" ? entry.kind : undefined;
  const isUnderWay = useActs(records).some((act) => act.target === entry.id && !isOver(act));
  const all = entry.count > 1 ? ` all ${entry.count.toLocaleString("en")}` : "";
  return (
    <Button
      variant="ghost"
      size="sm"
      className={below}
      aria-disabled={isUnderWay}
      onClick={() => {
        if (!isUnderWay)
          records.undo(entry.id, whatOf(entry, kind ? records.fields(kind) : undefined));
      }}
    >
      {isUnderWay ? "Undoing…" : `Undo${all}`}
    </Button>
  );
}

/** What stood there before a change comes back as an edit like any other. */
function Restore({
  entry,
  fields: only,
  restored,
}: {
  entry: Extract<Change, { entry: "change" }>;
  fields: string[];
  restored: (() => void) | undefined;
}) {
  const source = useSource();
  const { records } = source;
  const { kind, record_id: id } = entry;
  const { fields } = useFields(records, kind);
  const seen = useSeen(records, id);
  if (!fields || !seen) return null;
  /** Whether it can be put there, and is not there now. */
  const isMissing = ({ is, text, shows }: Earlier) => {
    if (records.column({ kind, column: shows })!.read(seen) === text) return false;
    if (is.type === "link") return !!records.get(text) && !records.get(text)!.trashed_at;
    if (is.type === "person") return personIn(source, text)?.left === false;
    return !!wordsOf(source, is, text);
  };
  const earlier = earlierIn(entry, fields, only).filter(isMissing);
  if (!earlier.length) return null;
  return (
    <div className="flex min-w-0 flex-wrap gap-1">
      {earlier.map((one) => (
        <Button
          key={one.shows}
          variant="ghost"
          size="sm"
          className={cn(below, "ml-0 max-w-full first:-ml-2")}
          onClick={() => {
            records.set({ kind, id, column: one.comesBack() }, one.text);
            restored?.();
          }}
        >
          <span className="truncate">Restore {wordsOf(source, one.is, one.text)}</span>
        </Button>
      ))}
    </div>
  );
}

/** The sentence with its time, and what it opens below. */
function Line({ entry, children }: { entry: Change; children: ReactNode }) {
  const at = new Date(entry.at);
  return (
    <div className="flex min-h-5 items-baseline gap-3">
      <p className="min-w-0 flex-1 text-pretty wrap-anywhere text-text-2">
        <span className={cn(isGone(entry) && "line-through decoration-text-3")}>
          <Who entry={entry} /> {children}
        </span>
        {!entry.in_force && ", taken back since"}
        {entry.stayed === "all" && ", but everything stayed as it was"}
        {entry.stayed === "some" && ", but some of it stayed as it was"}
      </p>
      <time
        dateTime={entry.at}
        title={at.toLocaleString("en-GB", { dateStyle: "full", timeStyle: "short" })}
        className="shrink-0 text-xs text-text-2 tabular-nums"
      >
        {time(entry.at)}
      </time>
    </div>
  );
}

function Changed({ entry, about }: { entry: Extract<Change, { entry: "change" }>; about: About }) {
  const { records } = useSource();
  const { fields } = useFields(records, entry.kind);
  const [open, setOpen] = useState(false);
  const { what, kind, record_id: id, undoes } = entry;
  const isOwn = id === about.id;
  const it = isOwn ? `this ${kind}` : <Named {...{ kind, id }} />;
  const parts = fields ? partsOf(entry, fields, about.fields) : [];
  const undone = !!undoes;
  if (what !== "edited" || !parts.length) {
    // Somebody else has some of it by now.
    const without = what === "restored" ? parts : [];
    return (
      <Line entry={entry}>
        <Whole {...{ what, it, undone }} />
        {without.length > 0 && <Without parts={without} />}
      </Line>
    );
  }
  const isMany = parts.length > 2;
  const count = `made ${String(parts.length)} changes`;
  return (
    <>
      <Line entry={entry}>
        {undone && "took back "}
        {isMany ? (
          <>
            {undone ? `${String(parts.length)} changes` : count}
            {!isOwn && <> to {it}</>}
          </>
        ) : (
          <>
            <Listed
              all={parts.map((part, at) => (
                <Did key={at} {...{ part, undone }} />
              ))}
            />
            {!isOwn && <> for {it}</>}
          </>
        )}
      </Line>
      {(isMany || parts.some(isLong)) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1 self-start rounded-sm text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          <ChevronRight aria-hidden className={cn("size-3.5 text-icon", open && "rotate-90")} />
          {open ? "Show less" : "Show all of it"}
        </button>
      )}
      {open && (
        <ul className="flex flex-col gap-1.5 pl-4.5 text-text-2">
          {parts.map((part, at) => (
            <li key={at} className="text-pretty wrap-anywhere first-letter:uppercase">
              <Did {...{ part, undone }} whole />
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
const Without = ({ parts }: { parts: Part[] }) => (
  <>
    , without{" "}
    <Listed
      all={parts.map((part, at) => (
        <Fragment key={at}>
          the {part.what} <Said part={part} text={part.before || part.after} />
        </Fragment>
      ))}
    />
  </>
);

/** An agent is named with the person it works for, and the server by itself has nobody. */
function Who({ entry: { person, agent } }: { entry: Change }) {
  if (!person) return <b className="font-medium text-foreground">Snowblocks</b>;
  if (!agent) return <b className="font-medium text-foreground">{called(person)}</b>;
  return (
    <>
      <b className="font-medium text-foreground">{agent}</b> for {called(person)}
    </>
  );
}
function Face({ entry: { person } }: { entry: Change }) {
  const { members } = useSource();
  if (!person)
    return <span aria-hidden className="size-5 shrink-0 rounded-full bg-(--wash-press)" />;
  const member = [...(members?.values() ?? [])].find(
    ({ username }) => username === person.username,
  );
  return (
    <span aria-hidden className="shrink-0">
      <PersonPicture person={member ?? person} className="size-5 text-[0.625rem]" />
    </span>
  );
}
