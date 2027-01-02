import { useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { whenOf } from "@/lib/dates";
import { useClock } from "@/lib/today";
import { isOver } from "@/sync/records/act";
import { hasEnded } from "@/sync/records/jobs";
import type { By, Change, Job, Skipped } from "@/sync/records/types";
import { useActs, useJob, useShown } from "@/sync/records/use-records";
import { Progress } from "@/features/records/progress";
import { RecordLink } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import { NotReturned, WhatStayed } from "@/features/records/stayed";
import { useWhy } from "@/features/records/where";
import { Face, Who, whoIs } from "@/features/records/who";
import { columnIn, namesOf, useLargeLine, whyEnded } from "./words";

/** So many names are read at a time. */
const SOME = 20;
const said = (count: number) => count.toLocaleString("en");
const When = ({ at }: { at: string }) => useClock(() => whenOf(at));

/** One large change: how far it is, what it skipped and why, and the way back. */
export function LargePage({
  id,
  entry,
}: {
  /** What the server calls it. */
  id: string;
  /** What the history says of its last part, if it changed anything. */
  entry: Change | undefined;
}) {
  const { records, canEdit, me, members } = useSource();
  const say = useLargeLine();
  const job = useJob(records, id);
  const title = useRef<HTMLHeadingElement>(null);
  const run = job?.run ?? undefined;
  const act = useActs(records).findLast(
    (one) => one.does === "undo" && (one.id === run || one.target === run),
  );
  if (!job)
    return (
      <p role="status" className="text-text-2">
        Loading…
      </p>
    );
  const isRunning = !hasEnded(job);
  const member = members?.get(job.account_id);
  const by: By = entry ?? { person: member ?? null, agent: null };
  const isUndo = !!job.undoes;
  // The undo of this one, or how this one itself goes on.
  const undo = act?.target === run ? act : undefined;
  const isUnderWay = !!undo && !isOver(undo);
  const inForce = entry?.of_run?.in_force ?? 0;
  const mayEnd = job.account_id === me || ["owner", "admin"].includes(members?.get(me)?.role ?? "");
  const what = { did: "large", kind: job.kind, fields: job.fields, records: job.changed } as const;
  const [name, press] = ((): [string?, (() => void)?] => {
    const far = isUnderWay ? undo.job : undefined;
    if (isUnderWay)
      return undo.isStopping
        ? ["Stopping…"]
        : far
          ? ["Stop", () => records.stop(undo.id)]
          : ["Undoing…"];
    if (isRunning) return mayEnd ? ["Stop", () => records.jobs.stop(id)] : [];
    if (!canEdit || !run) return [];
    if (undo?.state === "stopped") return ["Go on", () => records.goOn(undo.id)];
    if (!inForce || !job.changed) return [];
    const isPartly = inForce < (entry?.of_run?.changes ?? 0);
    return [isPartly ? "Undo the rest" : "Undo all", () => void records.undo(run, what)];
  })();
  const now = isUnderWay ? undo.job : isRunning ? job : undefined;
  const isBack = entry?.entry === "change" ? entry.what === "restored" : isUndo;
  const why = whyEnded(job, job.account_id === me);
  const status = isUnderWay
    ? undo.job
      ? `Undoing, ${said(undo.job.done)} of ${said(undo.job.total)}`
      : "Undoing…"
    : undo?.state === "stopped" && undo.job
      ? `Undoing stopped after ${said(undo.job.done)} of ${said(undo.job.total)}`
      : job.state === "waiting"
        ? `Waiting for ${job.waiting_for?.account_id === me ? "your other" : `${job.waiting_for?.name ?? "another"}’s`} change`
        : isRunning
          ? `${said(job.done)} of ${said(job.total)}`
          : run && entry && !inForce
            ? entry.of_run?.stayed
              ? "Undone, but some of it stayed as it was"
              : "All of it was taken back"
            : job.state === "done"
              ? ""
              : `${job.state === "stopped" ? "Stopped" : "Ended"} after ${said(job.done)} of ${said(job.total)}. ${why ?? ""}`.trim();
  return (
    <>
      <header className="sticky top-0 z-10 flex flex-col gap-(--space-2) border-b border-hair bg-panel pb-(--space-4)">
        <div className="flex flex-wrap items-center gap-3">
          <Face entry={by} />
          <div className="min-w-0 flex-1 basis-48">
            <h2
              ref={title}
              tabIndex={-1}
              className="text-base font-normal text-pretty wrap-anywhere text-text-2 outline-none"
            >
              <Who entry={by} /> {say(job, { isRunning, isUndo, isBack })}
            </h2>
            {entry && (
              <p className="text-text-2">
                <When at={entry.at} />
              </p>
            )}
          </div>
          {name && (
            <Button
              variant="outline"
              className="max-sm:h-11 max-sm:w-full"
              aria-disabled={!press}
              onClick={press}
            >
              {name}
            </Button>
          )}
        </div>
        {now && (
          <Progress label={isUnderWay ? "Taken back" : "Changed"} all={now.total} done={now.done} />
        )}
        <p role="status" className="tabular-nums empty:hidden">
          {status}
        </p>
      </header>
      <Numbers job={job} />
      {act?.undone?.stayed.length && !act.job ? <WhatStayed undone={act.undone} /> : null}
      {act?.undone && <NotReturned undone={act.undone} />}
      <WhySkipped job={undo?.job ?? job} />
    </>
  );
}

/** How many of the records it changed, and how many not. */
function Numbers({ job: { changed, skipped, same, fields, undoes } }: { job: Job }) {
  const isPlain = !fields.length || undoes;
  const all: [string, number][] = [
    [undoes ? "Put back" : fields.length ? "Changed" : "Moved to the trash", changed],
    ...(skipped ? [[undoes ? "Stayed as they were" : "Skipped", skipped] as [string, number]] : []),
    ...(same && !isPlain ? [["Said that already", same] as [string, number]] : []),
  ];
  return (
    <dl className="flex flex-wrap gap-x-(--space-6) gap-y-(--space-2)">
      {all.map(([name, count]) => (
        <div key={name}>
          <dt className="text-text-2">{name}</dt>
          <dd className="text-base font-medium tabular-nums">{said(count)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The records that it left as they were: how many for each reason, and then which ones. */
function WhySkipped({ job }: { job: Job }) {
  const { records } = useSource();
  const why = useWhy();
  const { kind, reasons } = job;
  const all = useMemo(() => {
    const by = new Map<Skipped, string[]>();
    for (const { id, reason } of reasons) by.set(reason, [...(by.get(reason) ?? []), id]);
    return [...by].toSorted(([, one], [, other]) => other.length - one.length);
  }, [reasons]);
  const about = { kind, column: columnIn(records, job), label: namesOf(records, job) };
  if (!all.length) return null;
  return (
    <div className="flex flex-col gap-(--space-5)">
      {all.map(([reason, ids]) => (
        <section key={reason} aria-label={why(about, reason, ids.length)}>
          <h3 className="pb-1 font-medium text-pretty">{why(about, reason, ids.length)}</h3>
          <Names {...{ kind, ids }} job={job} isChanged={reason === "changed"} />
        </section>
      ))}
    </div>
  );
}
/** Some of them by name, and more once somebody asks. */
function Names({
  kind,
  ids,
  job,
  isChanged,
}: {
  kind: string;
  ids: string[];
  job: Job;
  isChanged: boolean;
}) {
  const { records } = useSource();
  const [size, setSize] = useState(SOME);
  const shown = useMemo(() => ids.slice(0, size), [ids, size]);
  useShown(records, shown);
  const left = ids.length - shown.length;
  return (
    <>
      <ul className="flex flex-col gap-1">
        {shown.map((id) => (
          <li key={id} className="text-pretty wrap-anywhere text-text-2">
            <RecordLink {...{ kind, id }} className="text-foreground" />
            {isChanged && <ChangedBy {...{ kind, id, job }} />}
          </li>
        ))}
      </ul>
      {left > 0 && (
        <button
          type="button"
          onClick={() => setSize(size + 100)}
          className="self-start rounded-sm py-1 text-text-2 hover:text-foreground max-sm:min-h-11"
        >
          Show {said(Math.min(left, 100))} more{left > 100 && ` of ${said(left)}`}
        </button>
      )}
    </>
  );
}
/** Who was there first. */
function ChangedBy({ kind, id, job }: { kind: string; id: string; job: Job }) {
  const { records, people } = useSource();
  const [who, setWho] = useState<By>();
  const fields = job.fields.map((field) => field.split(".")[0]!).join(" ");
  useEffect(() => {
    let isHere = true;
    void records
      .whoChanged({ kind, id }, fields ? fields.split(" ") : "deleted")
      .then((by) => isHere && setWho(by));
    return () => void (isHere = false);
  }, [records, kind, id, fields]);
  if (!who) return null;
  const names = namesOf(records, job);
  return ` ${whoIs(people, who)} changed ${names.startsWith("a field") ? names : `the ${names}`} since`;
}
