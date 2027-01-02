import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { whenOf } from "@/lib/dates";
import { useClock } from "@/lib/today";
import { isOver } from "@/sync/records/act";
import { fieldsOf, isChange } from "@/sync/records/entries";
import type { Change, Undone } from "@/sync/records/types";
import { useActs, useTimeline } from "@/sync/records/use-records";
import { Activity } from "./activity";
import { whatOf } from "./changes";
import { isLeft } from "./entry";
import { useSource } from "./source";
import { NotReturned, StayedValue } from "./stayed";
import { Face, Who } from "./who";

/** Everything that changed, or one run or one change with the way back for all of it. */
export function ChangesPage({ id }: { id: string | undefined }) {
  return (
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="flex max-w-3xl flex-col gap-(--space-4) px-(--space-4) pb-(--space-10) sm:px-(--space-6) [&>:first-child]:pt-(--space-4)">
        {id && <Head id={id} />}
        <div>
          <Activity
            about={id ? { id } : {}}
            empty={id ? "There is nothing here." : "Nothing changed yet."}
          />
        </div>
      </div>
    </div>
  );
}

const hasOptions = ({ options = [] }: Change) => options.length > 0;
const said = (count: number) => count.toLocaleString("en");
/** Who did it, how much of it counts, and the way back. */
function Head({ id }: { id: string }) {
  const { records, canEdit: edits, block } = useSource();
  const { entries: found } = useTimeline(records, { id });
  // Only a record has anything else.
  const entries = useMemo(() => found?.filter(isChange), [found]);
  const newest = entries?.[0];
  // Whoever cannot change an option cannot take that back either.
  const canEdit = edits && (!!block.options?.canChange || !entries?.some(hasOptions));
  const act = useActs(records).findLast(({ does, target }) => does === "undo" && target === id);
  const [isStopping, setStopping] = useState(false);
  const title = useRef<HTMLHeadingElement>(null);
  const isRun = newest?.run === id && !!newest.of_run;
  const isKnown = isRun || newest?.id === id;
  const all = isRun ? newest.of_run!.changes : 1;
  // Nobody can take back that something was erased, nor what somebody did with it before.
  const run = isRun ? newest.of_run! : undefined;
  const inForce = run ? run.in_force : newest?.in_force ? 1 : 0;
  const erased = run ? (run.erased ?? 0) : newest?.in_force && !isLeft(newest) ? 1 : 0;
  const counting = inForce - erased;
  const isPartly = !!(run ? run.partly_erased : counting && newest?.erased);
  const isUnderWay = !!act && !isOver(act);
  // It can be from before a reload.
  const isBegun = isRun && !!records.undoing(id);
  const isStopped = act ? act.state === "stopped" : isBegun && counting > 0;
  // The answer to an undo is there before the list is read again.
  const [before, setBefore] = useState(entries);
  if (isUnderWay && before !== entries) setBefore(entries);
  const left = act?.undone && before === entries ? act.undone.left : counting;
  const back = all - erased - left;
  const hasStayed = !!act?.undone?.stayed_count || (run ? run.stayed > 0 : !!newest?.stayed);
  const isErasing =
    !isRun &&
    newest?.entry !== "options" &&
    (newest?.entry === "change" ? newest : newest?.records[0])?.what === "erased";
  const canUndo = canEdit && isKnown && !isErasing && (isUnderWay || left > 0);
  // The button that had the keyboard is gone.
  useEffect(() => {
    if (isKnown && !canUndo && document.activeElement === document.body)
      title.current?.focus({ preventScroll: true });
  }, [isKnown, canUndo]);
  // It was finished while nobody was here, so this only asks what stayed.
  const isUntold = canEdit && isBegun && !act && counting === 0;
  useEffect(() => {
    if (isUntold) records.undo(id, { did: "run", changes: all });
  }, [records, id, isUntold, all]);
  if (!isKnown) return null;

  const undo = () => {
    setStopping(false);
    if (act?.state === "stopped") records.goOn(act.id);
    else
      records.undo(
        id,
        isRun
          ? { did: "run", changes: left }
          : newest.entry === "change"
            ? whatOf(newest, records.fields(newest.kind), records.words(newest.kind))
            : whatOf(newest, undefined),
      );
  };
  const [name, press] = ((): [string, (() => void)?] => {
    if (isUnderWay) {
      if (isStopping) return ["Stopping…"];
      if (!act.undone?.left) return ["Undoing…"];
      return ["Stop", () => (setStopping(true), records.stop(act.id))];
    }
    if (isStopped) return ["Go on", undo];
    if (left < all) return [`Undo the other ${said(left)}`, undo];
    if (isPartly) return ["Undo the rest", undo];
    return [isRun || newest.count > 1 ? "Undo all" : "Undo", undo];
  })();
  const backOf = `${said(back)} of ${said(all)}`;
  const isGone = isPartly || erased > 0;
  const status = ((): string => {
    if (act?.state === "unknown") return "No answer yet. It goes on once there is one.";
    if (isUnderWay) return back ? `${backOf} changes taken back` : "";
    if (isStopped) return `Stopped at ${backOf}`;
    if (!isErasing && !left && !back && isGone) return "What it changed was erased since.";
    if (!left) {
      if (newest.stayed === "all" && !isRun)
        return "It was taken back, but everything stayed as it was";
      return `${isRun ? "All of it" : "It"} was taken back${hasStayed ? ", except what stayed" : isGone ? ", except what was erased since" : ""}`;
    }
    if (back) return `${backOf} changes taken back${isGone ? ", and some was erased since" : ""}`;
    return isGone ? "Some of it was erased since." : "";
  })();
  const many = isRun
    ? `${said(all)} ${all === 1 ? "change" : "changes"}, the last one`
    : newest.entry === "options"
      ? fieldsOf(newest).length
        ? "A change of the fields of the team,"
        : "A change of what the whole team chooses from,"
      : `A change of ${said(newest.count)} ${newest.count === 1 ? "record" : "records"},`;
  return (
    <>
      <header className="sticky top-0 z-10 flex flex-col gap-(--space-2) border-b border-hair bg-panel pb-(--space-4)">
        <div className="flex flex-wrap items-center gap-3">
          <Face entry={newest} />
          <div className="min-w-0 flex-1 basis-48">
            <h2
              ref={title}
              tabIndex={-1}
              className="text-base font-normal wrap-anywhere text-text-2 outline-none"
            >
              <Who entry={newest} />
            </h2>
            <p className="text-text-2">
              {many} <When at={newest.at} />
            </p>
          </div>
          {canUndo && (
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
        {(isUnderWay || isStopped) && back > 0 && <Bar {...{ all, back }} />}
        <p role="status" className="tabular-nums empty:hidden">
          {status}
        </p>
      </header>
      {act?.undone?.stayed.length ? (
        <WhatStayed undone={act.undone} />
      ) : (
        isRun &&
        run!.stayed > 0 && (
          <p className="text-pretty text-text-2">
            In {said(run!.stayed)} of them something stayed as it was.
          </p>
        )
      )}
      {act?.undone && <NotReturned undone={act.undone} />}
    </>
  );
}
const When = ({ at }: { at: string }) => useClock(() => whenOf(at));
const Bar = ({ all, back }: { all: number; back: number }) => (
  <div
    role="progressbar"
    aria-label="Taken back"
    aria-valuemin={0}
    aria-valuemax={all}
    aria-valuenow={back}
    className="h-1 overflow-hidden rounded-full bg-(--wash-press)"
  >
    <div
      className="h-full origin-left bg-foreground transition-transform motion-reduce:transition-none"
      style={{ transform: `scaleX(${String(back / all)})` }}
    />
  </div>
);
function WhatStayed({ undone: { stayed, stayed_count } }: { undone: Undone }): ReactNode {
  const others = stayed_count - stayed.length;
  return (
    <section
      aria-label="What stayed"
      className="rounded-lg border border-hair-2 bg-(--wash) p-(--space-3)"
    >
      <h3 className="pb-1 font-medium">What stayed</h3>
      <ul className="flex flex-col gap-1">
        {stayed.map((one, at) => (
          <li key={at} className="text-pretty wrap-anywhere">
            <StayedValue one={one} />
          </li>
        ))}
        {others > 0 && <li className="text-text-2">and {said(others)} more</li>}
      </ul>
    </section>
  );
}
