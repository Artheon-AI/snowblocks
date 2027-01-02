import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { dayOf, headOf } from "@/lib/dates";
import { useTodayHere } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import { fieldsOf, isChange, isPointer, keyOf } from "@/sync/records/entries";
import type { About, Change, Entry as AnyEntry, Pointer } from "@/sync/records/types";
import { useChangingTimeline, useShown } from "@/sync/records/use-records";
import { namedIn } from "./changes";
import { Entry, Run, SaysDay, undoneBy, type Edited, kindAmong } from "./entry";
import { useAsSeen } from "./pointers";
import { useSource } from "./source";
import { useStillTyping, useWriting } from "./still-typing";
import { useChoices, WhatShows } from "./what-shows";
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
  const { records, block, onTimeline } = useSource();
  // The headings say "Today" and "Yesterday".
  useTodayHere();
  const saysOptions = !!block.options;
  const isWhole = limit === undefined;
  const isOfRecord = !!about.kind && !about.fields;
  const [show, setShow] = useState<string>();
  const { timeline, entries, hasMore, older, available, isReading, failed, isBefore } =
    useChangingTimeline(records, show ? { ...about, show } : about);
  const { seen, isOpen, setOpen, closeAll } = useAsSeen(timeline, entries);
  const choices = useChoices(isWhole && isOfRecord ? available : []);
  const known = useMemo(
    // Whoever has no list of the options sees nothing of those.
    () => seen.filter((one) => one.entry !== "options" || saysOptions || fieldsOf(one).length > 0),
    [seen, saysOptions],
  );
  const changes = useMemo(() => known.filter(isChange), [known]);
  useShown(
    records,
    useMemo(
      () => [
        ...new Set([
          ...changes.flatMap(namedIn),
          ...(entries ?? []).filter(isPointer).map(({ id }) => id),
          ...known.filter(isPointer).map(({ id }) => id),
        ]),
      ],
      [changes, entries, known],
    ),
  );
  useAllFields(records, changes);
  /** The lines of several changes that are open, by what is in them. */
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  const [looked, look] = useState<Pick<Pointer, "kind" | "id">>();
  const opener = useRef<HTMLElement>(null);
  const [asked, setAsked] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  const isAtEnd = asked && !hasMore;
  // The button that had the keyboard is gone.
  useEffect(() => {
    if (isAtEnd && document.activeElement === document.body)
      list.current?.focus({ preventScroll: true });
  }, [isAtEnd]);
  const { box, hold, letters } = useStillTyping<HTMLDivElement>();
  const { follow, wasWriting } = useWriting();
  const all = useRef<HTMLButtonElement>(null);
  /** What had the keyboard in here. It may be gone, and with it what somebody typed in. */
  const last = useRef<Element>(null);
  useLayoutEffect(() => {
    if (last.current?.isConnected !== false || document.activeElement !== document.body) return;
    last.current = null;
    if (wasWriting()) hold();
    else box.current?.focus({ preventScroll: true });
  });
  /** How often the kind that they looked at was gone. */
  const [returns, setReturns] = useState(0);
  useLayoutEffect(() => {
    const { activeElement } = document;
    // The button that they chose can go a moment later.
    const isAtChoices = all.current?.parentElement?.contains(activeElement);
    if (returns && (isAtChoices || [document.body, box.current].includes(activeElement as never)))
      (all.current ?? box.current)?.focus({ preventScroll: true });
  }, [returns, box]);
  const choose = (next: string | undefined) => {
    setShow(next);
    setAsked(false);
    closeAll();
  };
  // Nobody stays in front of an empty list, whoever took the last one away.
  if (show && !isBefore && entries && !known.length && !hasMore) {
    choose(undefined);
    setReturns(returns + 1);
  }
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
  const Look = looked && onTimeline[looked.kind]?.Look;

  // A line that only took back another one in here is no news: that one says it.
  const saysIt = (one: AnyEntry) =>
    isChange(one) && changes.some(({ id, ...other }) => id === one.undoes && !other.undoes);
  const folds = about.kind
    ? folded(known.filter((one) => !saysIt(one)))
    : known.map((one) => [one]);
  const rows = folds.slice(0, limit);
  const dayAt = (at: number) => rows[at]?.[0] && headOf(rows[at][0].at);
  const olderOnes = older ? `Show older, ${older.toLocaleString("en")} more` : "Show older";
  const line = (entries: AnyEntry[]) => {
    const [entry] = entries as [AnyEntry, ...AnyEntry[]];
    if (isPointer(entry)) {
      const { Line } = onTimeline[entry.kind]!;
      return (
        <Line
          {...{ entry }}
          on={about.id!}
          isOpen={isOpen(entry)}
          setOpen={(open) => setOpen(entry, open)}
          look={(from) => {
            opener.current = from;
            look(entry);
          }}
        />
      );
    }
    if (entries.length === 1) return <Entry {...{ entry, about }} by={undoneBy(entry, changes)} />;
    const keys = entries.map(keyOf);
    return (
      <Run
        {...{ about }}
        entries={entries as Edited[]}
        all={changes}
        open={keys.some((key) => unfolded.has(key))}
        setOpen={(open) =>
          setUnfolded((now) => {
            const others = [...now].filter((key) => !keys.includes(key));
            return new Set(open ? [...others, ...keys] : others);
          })
        }
      />
    );
  };
  const shown = () => {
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
    if (!rows.length && !hasMore) return <p className="py-(--space-3) text-text-2">{empty}</p>;
    return (
      <>
        <ol ref={list} tabIndex={-1} aria-label="Activity" className="flex flex-col outline-none">
          {rows.map((entries, at) => {
            const [entry] = entries as [AnyEntry, ...AnyEntry[]];
            const day = dayAt(at);
            const joins = isWhole ? dayAt(at + 1) === day : at + 1 < rows.length;
            return (
              // Whoever reads a line that they opened keeps it when something is added to it.
              <li key={keyOf(entries.at(-1)!)}>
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
                  <Doer
                    entry={entry}
                    kind={
                      isPointer(entry) ? entry.kind : kindAmong(entries.filter(isChange), about)
                    }
                  />
                  {line(entries)}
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
      </>
    );
  };
  return (
    <SaysDay value={!isWhole}>
      <div
        ref={box}
        tabIndex={-1}
        {...letters}
        onFocus={(event) => {
          // Open menus are inside only for React. They return the keyboard themselves.
          if (event.currentTarget.contains(event.target)) last.current = event.target;
          follow.onFocus(event);
        }}
        onBlur={(event) => {
          follow.onBlur();
          letters.onBlur(event);
        }}
        className="flex min-w-0 flex-col outline-none"
      >
        <WhatShows {...{ choices, show, choose, all }} />
        {isOfRecord &&
          Object.entries(onTimeline).map(
            ([kind, { Left }]) => Left && <Left key={kind} on={about.id!} />,
          )}
        {shown()}
        {Look && (
          <Look
            key={looked.id}
            id={looked.id}
            closed={() => look(undefined)}
            finalFocus={() => (opener.current?.isConnected ? opener.current : box.current)}
          />
        )}
      </div>
    </SaysDay>
  );
}

/**
 * Three or more changes in a row on one day are one line, and two of what an agent did in one go.
 * Anything else stands by itself.
 */
function folded(all: AnyEntry[]) {
  const rows: AnyEntry[][] = [];
  let row: Change[] = [];
  const end = () => {
    const run = row[0]?.run;
    const isOneGo = row.length > 1 && !!run && row.every((one) => one.run === run);
    if (row.length > 2 || isOneGo) rows.push(row);
    else rows.push(...row.map((one) => [one]));
    row = [];
  };
  for (const entry of all) {
    if (isPointer(entry) || (row[0] && headOf(row[0].at) !== headOf(entry.at))) end();
    if (isPointer(entry)) rows.push([entry]);
    else row.push(entry);
  }
  end();
  return rows;
}
