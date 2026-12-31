import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { dayOf, headOf } from "@/lib/dates";
import { useTodayHere } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import type { About, Change } from "@/sync/records/types";
import { useShown, useTimeline } from "@/sync/records/use-records";
import { namedIn } from "./changes";
import { Entry, keyOf, Run, SaysDay, undoneBy, type Edited, kindAmong } from "./entry";
import { useSource } from "./source";
import { Doer } from "./who";

/** Learns what the records of these kinds can say. A line about several of them names the fields. */
function useAllFields(records: RecordsOfPage, all: Change[]) {
  const kinds = [...new Set(all.flatMap((one) => (one.entry === "change" ? one.kind : [])))].join(
    " ",
  );
  useEffect(() => {
    for (const kind of kinds.split(" "))
      if (kind && !records.fields(kind)) void records.learn(kind);
  }, [records, kinds]);
  useSyncExternalStore(
    (changed) => records.watch("fields", changed),
    () => kinds.split(" ").filter((kind) => kind && records.fields(kind)).length,
  );
}

/** What happened, the newest first: to a record, to some of its fields, in a run or everywhere. */
export function Activity({
  about,
  empty,
  limit,
}: {
  about: About;
  empty: string;
  /** Only so many lines, each with its day, where another place has all of them. */
  limit?: number;
}) {
  const { records, block } = useSource();
  // The headings say "Today" and "Yesterday".
  useTodayHere();
  const saysOptions = !!block.options;
  const { timeline, entries, hasMore, older, isReading, failed } = useTimeline(records, about);
  const known = useMemo(
    // A newer server can tell of something that this version does not know.
    () =>
      entries?.filter(
        ({ entry }) =>
          entry === "change" || entry === "save" || (entry === "options" && saysOptions),
      ) ?? [],
    [entries, saysOptions],
  );
  useShown(
    records,
    useMemo(() => [...new Set(known.flatMap(namedIn))], [known]),
  );
  useAllFields(records, known);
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
  const saysIt = ({ undoes }: Change) =>
    known.some(({ id, ...one }) => id === undoes && !one.undoes);
  const isWhole = limit === undefined;
  const all = about.kind ? folded(known.filter((one) => !saysIt(one))) : known.map((one) => [one]);
  const rows = all.slice(0, limit);
  if (!rows.length && !hasMore) return <p className="py-(--space-3) text-text-2">{empty}</p>;
  const dayAt = (at: number) => rows[at]?.[0] && headOf(rows[at][0].at);
  const olderOnes = older ? `Show older, ${older.toLocaleString("en")} more` : "Show older";
  return (
    <SaysDay value={!isWhole}>
      <div className="flex min-w-0 flex-col">
        <ol ref={list} tabIndex={-1} aria-label="Activity" className="flex flex-col outline-none">
          {rows.map((entries, at) => {
            const [entry] = entries as [Change, ...Change[]];
            const day = dayAt(at);
            const joins = isWhole ? dayAt(at + 1) === day : at + 1 < rows.length;
            return (
              <li
                // Whoever reads a line that they opened keeps it open when something is added to it.
                key={entries.length > 1 ? day : keyOf(entry)}
              >
                {isWhole && dayAt(at - 1) !== day && (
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
                  <Doer entry={entry} kind={kindAmong(entries, about)} />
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
        {isWhole && hasMore && (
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
            {isReading ? "Loading…" : olderOnes}
          </button>
        )}
        {(asked || !about.kind) && failed && (
          <p role="alert" className="pt-2 text-text-2">
            Could not load more. Try again.
          </p>
        )}
      </div>
    </SaysDay>
  );
}
/** Three or more in a row on one day are one line, and two of what an agent did in one go. */
function folded(all: Change[]) {
  const rows: Change[][] = [];
  let row: Change[] = [];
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
