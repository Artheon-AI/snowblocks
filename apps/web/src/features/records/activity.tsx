import { ChevronRight, Undo2 } from "lucide-react";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { clock, dayOf, fullDate, headOf } from "@/lib/dates";
import { cn } from "@/lib/utils";
import type { About, OfRecords } from "@/sync/records/types";
import { isOver } from "@/sync/records/acts";
import { cellOf } from "@/sync/records/columns";
import {
  useActs,
  useFields,
  useSeen,
  useShown,
  useTimeline,
  useOf,
} from "@/sync/records/use-records";
import { namedIn, numbered, partsOf, whatOf, type Part } from "./changes";
import { useRecordLink } from "./record-link";
import { Did, isLong, Listed, Named, Said, Saved, Whole } from "./sentence";
import { useSource } from "./source";
import { Face, Who, whoIs } from "./who";

/** What happened, the newest first: to a record, to some of its fields, in a run or everywhere. */
export function Activity({ about, empty }: { about: About; empty: string }) {
  const { records } = useSource();
  const { timeline, entries, hasMore, isReading, failed } = useTimeline(records, about);
  const known = useMemo(
    // A newer server can tell of something that this version does not know.
    () =>
      entries?.filter((one): one is OfRecords => one.entry === "change" || one.entry === "save") ??
      [],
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
  // Nobody presses a button fourteen times to look through a run.
  const more = useRef<HTMLButtonElement>(null);
  const goesOn = !about.kind && hasMore && !isReading && !failed;
  useEffect(() => {
    if (!goesOn || !more.current) return;
    const near = new IntersectionObserver(
      // It can come into sight and be out of it before that in one call. The last one counts.
      (all) => {
        if (all.at(-1)?.isIntersecting) void timeline.older();
      },
      { rootMargin: "400px" },
    );
    near.observe(more.current);
    return () => near.disconnect();
  }, [timeline, goesOn, entries]);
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
  // A line that only took back another one in here is no news: that one says it.
  const saysIt = ({ undoes }: OfRecords) =>
    known.some(({ id, ...one }) => id === undoes && !one.undoes);
  const rows = about.kind ? folded(known.filter((one) => !saysIt(one))) : known.map((one) => [one]);
  if (!rows.length && !hasMore) return <p className="py-(--space-3) text-text-2">{empty}</p>;
  const dayAt = (at: number) => rows[at]?.[0] && headOf(rows[at][0].at);
  return (
    <div className="flex min-w-0 flex-col">
      <ol ref={list} tabIndex={-1} aria-label="Activity" className="flex flex-col outline-none">
        {rows.map((entries, at) => {
          const [entry] = entries as [OfRecords, ...OfRecords[]];
          const day = dayAt(at);
          const joins = dayAt(at + 1) === day;
          return (
            <li
              // Whoever reads a line that they opened keeps it open when something is added to it.
              key={entries.length > 1 ? day : keyOf(entry)}
            >
              {dayAt(at - 1) !== day && (
                <h4
                  title={dayOf(new Date(entry.at))}
                  className={cn(
                    "pb-(--space-2) text-xs font-medium text-text-3",
                    at > 0 && "pt-(--space-2)",
                  )}
                >
                  {day}
                </h4>
              )}
              <div className="group/item relative flex gap-(--space-3) pb-(--space-3-5)">
                {joins && (
                  <span
                    aria-hidden
                    className="absolute top-6 bottom-0 left-2.5 w-px -translate-x-1/2 bg-hair"
                  />
                )}
                <Face entry={entry} />
                {entries.length > 1 ? (
                  <Run {...{ entries: entries as Edited[], about, all: known }} />
                ) : (
                  <Entry {...{ entry, about }} by={undoneBy(entry, known)} />
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {hasMore && (
        <button
          ref={more}
          type="button"
          aria-disabled={isReading}
          onClick={() => {
            setAsked(true);
            if (!isReading) void timeline.older();
          }}
          className="self-start rounded-sm py-1 text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          {isReading ? "Loading…" : "Show older"}
        </button>
      )}
      {(asked || !about.kind) && failed && (
        <p role="alert" className="pt-2 text-text-2">
          Could not load more. Try again.
        </p>
      )}
    </div>
  );
}
type Edited = Extract<OfRecords, { entry: "change" }>;
/** Records that were saved together have the ID of their change in common. */
const keyOf = (entry: OfRecords) =>
  `${entry.id} ${entry.entry === "change" ? entry.record_id : ""}`;

/** Three or more in a row on one day are one line, and two of what an agent did in one go. */
function folded(all: OfRecords[]) {
  const rows: OfRecords[][] = [];
  let row: OfRecords[] = [];
  const end = () => {
    const run = row[0]?.run;
    const isOneGo = row.length > 1 && !!run && row.every((one) => one.run === run);
    if (row.length > 2 || isOneGo) rows.push(row);
    else rows.push(...row.map((one) => [one]));
    row = [];
  };
  for (const entry of all) {
    if (row[0] && headOf(row[0].at) !== headOf(entry.at)) end();
    row.push(entry);
  }
  end();
  return rows;
}
/** Who took it back, as far as that is known here. */
const undoneBy = ({ id, in_force }: OfRecords, all: OfRecords[]) =>
  in_force ? undefined : all.find(({ undoes }) => undoes === id);

/** Several changes as one line, such as "made 4 changes: owner, status and 2 more", which opens. */
function Run({ entries, about, all }: { entries: Edited[]; about: About; all: OfRecords[] }) {
  const { records, people } = useSource();
  const [open, setOpen] = useState(false);
  // Two people with the same name are two.
  const who = [
    ...new Map(
      entries.map((one) => [JSON.stringify([one.person?.username, one.agent]), whoIs(people, one)]),
    ).values(),
  ];
  const names = [
    ...new Set(
      entries.flatMap((entry) => {
        const fields = records.fields(entry.kind);
        return fields && entry.what === "edited"
          ? partsOf(entry, fields).map(({ what }) => what)
          : [];
      }),
    ),
  ];
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <div className="flex min-h-5 items-baseline gap-2">
        <Opener {...{ open, setOpen }}>
          <b className="font-medium text-foreground">
            {who.length > 2 ? `${who[0]!} and others` : who.join(" and ")}
          </b>{" "}
          made {entries.length} changes{names.length > 0 && `: ${inShort(names)}`}
        </Opener>
        <Time at={entries[0]!.at} />
      </div>
      {open && (
        <ul className="flex flex-col gap-(--space-2) py-1">
          {entries.map((entry) => (
            <li key={keyOf(entry)} className="group/item flex gap-2">
              <Face entry={entry} />
              <Entry {...{ entry, about }} by={undoneBy(entry, all)} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
/** "owner, status and 2 more" */
const inShort = (names: string[]) => {
  const said =
    names.length > 3 ? [...names.slice(0, 2), `${String(names.length - 2)} more`] : names;
  return said.length < 2 ? said.join("") : `${said.slice(0, -1).join(", ")} and ${said.at(-1)!}`;
};
const Opener = ({
  open,
  setOpen,
  children,
}: {
  open: boolean;
  setOpen: (open: boolean) => void;
  children: ReactNode;
}) => (
  <span className="min-w-0 flex-1">
    <button
      type="button"
      aria-expanded={open}
      onClick={() => setOpen(!open)}
      className="flex min-w-0 items-baseline gap-1 rounded-sm text-left text-pretty text-text-2 hover:text-foreground"
    >
      <span className="min-w-0 wrap-anywhere">{children}</span>
      <ChevronRight
        aria-hidden
        className={cn("size-3 shrink-0 self-center text-icon", open && "rotate-90")}
      />
    </button>
  </span>
);
const Time = ({ at }: { at: string }) => (
  <time dateTime={at} title={fullDate(at)} className="shrink-0 text-xs text-text-3 tabular-nums">
    {clock(at)}
  </time>
);

/** One entry: who did it, what they did and when, and what can be done about it. */
function Entry({
  entry,
  about,
  by,
}: {
  entry: OfRecords;
  about: About;
  /** The entry that took this one back. */
  by: OfRecords | undefined;
}) {
  const { records, canEdit, people } = useSource();
  // Nobody brings back who was erased, then or since.
  const only = entry.entry === "change" ? entry.record_id : "";
  const isMissing = useOf(records, only, () => !!only && records.isMissing(only));
  const isErased =
    isMissing || (entry.entry === "change" ? entry : entry.records[0])?.what === "erased";
  /** In the list of everything it stands for its whole run. People look at that before they undo it. */
  const run =
    !about.kind && !about.id && (entry.of_run?.changes ?? 0) > 1 ? entry.of_run! : undefined;
  /** The page of a change has the buttons for all of it above. */
  const isOwn = entry.id === about.id;
  const isShort = entry.count > (entry.entry === "change" ? 1 : entry.records.length);
  // The page of a record has the trash and the way out of it above.
  const isStill = useIsStill(entry, !!about.kind);
  const canUndo =
    canEdit && !run && !isOwn && entry.in_force && entry.count > 0 && !isErased && isStill;
  const left = run ? leftOfRun(run) : leftOf(entry, by && whoIs(people, by));
  const undo = canUndo && <Undo entry={entry} />;
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col gap-1", left.gone && "[&_p_*]:text-text-2")}>
      {run ? (
        <Line {...{ entry, undo, ...left }}>
          {entry.undoes ? "took back" : "made"} {numbered(run.changes, "change")}
        </Line>
      ) : entry.entry === "save" ? (
        <Line {...{ entry, undo, ...left }}>
          <Saved entry={entry} />
        </Line>
      ) : (
        <Changed {...{ entry, about, undo, ...left }} />
      )}
      <div className="flex flex-wrap gap-x-2 empty:hidden">
        {run && <ShowAll id={entry.run!} what={numbered(run.changes, "change")} />}
        {!run && !isOwn && isShort && !isErased && (
          <ShowAll id={entry.id} what={numbered(entry.count, "record")} />
        )}
      </div>
    </div>
  );
}
/**
 * Whether something of a change is there as it left it. Without that there is nothing to take back.
 * Elsewhere than at a record nobody may know, and the undo says so.
 */
function useIsStill(entry: OfRecords, isAtRecord: boolean) {
  const { records } = useSource();
  const id = entry.entry === "change" ? entry.record_id : "";
  const seen = useSeen(records, id);
  if (!isAtRecord || entry.entry !== "change") return true;
  const fields = records.fields(entry.kind);
  if (entry.what !== "edited" || !fields || !seen) return false;
  return partsOf(entry, fields).some(({ is, column, before, after }) => {
    const isOne = "most" in is && !!is.most && column === is.field;
    const cell = isOne ? cellOf.value(is.field, after || before) : column;
    return records.column({ kind: entry.kind, column: cell })?.read(seen) === after;
  });
}
/** Whether nothing is left of it, and what a sentence about it ends with. */
type Left = { gone: boolean; end: string };
const leftOf = ({ in_force, stayed }: OfRecords, by: string | undefined): Left => ({
  gone: !in_force && !stayed,
  end:
    (in_force ? "" : ` Undone${by ? ` by ${by}` : ""}`) +
    (stayed === "all"
      ? ", but everything stayed as it was"
      : stayed
        ? ", but some of it stayed as it was"
        : ""),
});
const leftOfRun = ({ changes, in_force, stayed }: NonNullable<OfRecords["of_run"]>): Left => ({
  gone: !in_force && !stayed,
  end:
    (!in_force
      ? " Undone"
      : in_force < changes
        ? ` ${(changes - in_force).toLocaleString("en")} of ${changes.toLocaleString("en")} undone`
        : "") +
    (stayed ? `, but in ${stayed.toLocaleString("en")} of them something stayed as it was` : ""),
});

const below = "-ml-2 self-start text-text-2 max-sm:h-11";
function ShowAll({ id, what }: { id: string; what: string }) {
  return (
    <a
      {...useRecordLink("changes", id)}
      className={cn(buttonVariants({ variant: "ghost", size: "sm" }), below)}
    >
      Show all {what}
    </a>
  );
}
function Undo({ entry }: { entry: OfRecords }) {
  const { records } = useSource();
  const kind = entry.entry === "change" ? entry.kind : undefined;
  const isUnderWay = useActs(records).some((act) => act.target === entry.id && !isOver(act));
  const all = entry.count > 1 ? ` all ${entry.count.toLocaleString("en")}` : "";
  return (
    <button
      type="button"
      aria-disabled={isUnderWay}
      onClick={() => {
        if (!isUnderWay)
          records.undo(entry.id, whatOf(entry, kind ? records.fields(kind) : undefined));
      }}
      className={cn(
        "flex shrink-0 items-center gap-1 rounded-sm text-xs text-text-2 opacity-0 group-hover/item:opacity-100 hover:text-foreground focus-visible:opacity-100 pointer-coarse:opacity-100 max-sm:-my-3 max-sm:min-h-11",
        isUnderWay && "opacity-100",
      )}
    >
      <Undo2 aria-hidden className="size-3" />
      {isUnderWay ? "Undoing…" : `Undo${all}`}
    </button>
  );
}

type Said = { entry: OfRecords; undo: ReactNode } & Left;
/** The sentence with its time, and the way back. */
function Line({ entry, undo, gone, end, children }: Said & { children: ReactNode }) {
  return (
    <div className="flex min-h-5 items-baseline gap-2">
      <p className="min-w-0 flex-1 text-pretty wrap-anywhere text-text-2">
        <span className={cn(gone && "line-through decoration-text-3")}>
          <Who entry={entry} /> {children}
        </span>
        {end && <span className="text-text-3">{end}</span>}
      </p>
      {undo}
      <Time at={entry.at} />
    </div>
  );
}

function Changed({ entry, about, ...said }: Said & { entry: Edited; about: About }) {
  const { records } = useSource();
  const { fields } = useFields(records, entry.kind);
  const [open, setOpen] = useState(false);
  const { what, kind, record_id: id, undoes } = entry;
  const isOwn = id === about.id;
  const named = what === "erased" ? `a ${kind}` : <Named {...{ kind, id }} />;
  const it = isOwn ? `this ${kind}` : named;
  const parts = fields ? partsOf(entry, fields, about.fields) : [];
  const undone = !!undoes;
  if (what !== "edited" || !parts.length) {
    // Somebody else has some of it by now.
    const without = what === "restored" ? parts : [];
    return (
      <Line {...{ entry, ...said }}>
        <Whole {...{ what, it, undone }} />
        {without.length > 0 && <Without parts={without} />}
      </Line>
    );
  }
  const isMany = parts.length > 2;
  const count = `${String(parts.length)} changes`;
  const all = open && (
    <ul className="flex flex-col gap-1.5 text-text-2">
      {parts.map((part, at) => (
        <li key={at} className="text-pretty wrap-anywhere first-letter:uppercase">
          <Did {...{ part, undone }} whole />
        </li>
      ))}
    </ul>
  );
  if (isMany)
    return (
      <>
        <div className="flex min-h-5 items-baseline gap-2">
          <span className="min-w-0 flex-1">
            <Opener {...{ open, setOpen }}>
              <span className={cn(said.gone && "line-through decoration-text-3")}>
                <Who entry={entry} /> {undone ? "took back" : "made"} {count}
                {!isOwn && <> to {records.called(id) ?? `a ${kind}`}</>}
                {`: ${inShort([...new Set(parts.map(({ what }) => what))])}`}
              </span>
              {said.end && <span className="text-text-3">{said.end}</span>}
            </Opener>
          </span>
          {said.undo}
          <Time at={entry.at} />
        </div>
        {all}
      </>
    );
  return (
    <>
      <Line {...{ entry, ...said }}>
        {undone && "took back "}
        <Listed
          all={parts.map((part, at) => (
            <Did key={at} {...{ part, undone }} of={!isOwn && !at && it} />
          ))}
        />
      </Line>
      {parts.some(isLong) && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex items-center gap-1 self-start rounded-sm text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          {open ? "Show less" : "Show all of it"}
          <ChevronRight aria-hidden className={cn("size-3 text-icon", open && "rotate-90")} />
        </button>
      )}
      {all}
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
