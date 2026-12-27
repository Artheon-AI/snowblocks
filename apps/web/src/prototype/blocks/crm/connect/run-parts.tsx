// PROTOTYPE ONLY. What an agent changed, where somebody meets it: one line over a table and on a
// record, a small mark in every cell it touched, and a window with each value before and after.
import { ArrowRight, Bot, Undo2, X } from "lucide-react";

import { cn } from "@/lib/utils";

import { closeOverlay, openRecord } from "../../../nav";
import { Button } from "../../../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../../../ui/dialog";
import { openWindow, told } from "../actions";
import { valueOf } from "../derive";
import { RecordMark, whoName } from "../marks";
import {
  KIND_NAME,
  recordIn,
  same,
  undoEntries,
  undoRun,
  useCrm,
  type Data,
  type Entry,
  type Rec,
} from "../model";
import { fieldAt } from "../schema";
import { textOf } from "../values";
import { changeAt, recordsIn, runsIn, seenRun, useFresh, useRuns, type Run } from "./runs";

const count = (many: number, one: string, more = `${one}s`) =>
  `${String(many)} ${many === 1 ? one : more}`;

/** "12 companies", or "9 companies and 3 contacts". */
function where(data: Data, run: Run): string {
  const recs = recordsIn(data, run);
  return (["company", "person", "deal"] as const)
    .flatMap((kind) => {
      const many = recs.filter((rec) => rec.kind === kind).length;
      return many ? [count(many, KIND_NAME[kind].one, KIND_NAME[kind].many)] : [];
    })
    .join(" and ");
}

function takeBack(run: Run): void {
  told(`Everything ${run.who.name} changed is back to what it was`, undoRun(run.id));
}

/** Over the pages of the CRM, from the first change until somebody puts it away. */
export function RunLine({ of: ref }: { of?: string }) {
  const data = useCrm();
  const run = useFresh(data);
  const working = useRuns().working === run?.id;
  const mine = ref ? (run?.changes.get(ref) ?? []) : [];
  if (!run || (ref && mine.length === 0)) return null;
  return (
    <div
      role="status"
      className={cn(
        "flex shrink-0 items-center gap-2 bg-(--wash) py-(--space-1-5)",
        ref
          ? "rounded-lg pr-1.5 pl-(--space-3)"
          : "border-b border-hair pr-(--space-2) pl-(--space-4)",
      )}
    >
      <Bot aria-hidden className={cn("size-4 shrink-0 text-icon", working && "animate-pulse")} />
      <p className="min-w-0 flex-1 text-pretty tabular-nums">
        <span className="font-medium">{whoName(run.who)}</span>{" "}
        {ref
          ? `changed ${count(mine.length, "value")} here`
          : working
            ? `is at work, ${count(run.values, "value")} on ${where(data, run)} so far`
            : `changed ${count(run.values, "value")} on ${where(data, run)}`}
      </p>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => openWindow("run", { name: run.id, ...(ref ? { refs: [ref] } : {}) })}
      >
        Show
      </Button>
      {!working && (
        <Button
          data-changes
          variant={ref ? "ghost" : "outline"}
          size="sm"
          onClick={() =>
            ref
              ? told(
                  `${recordIn(data, ref)?.name ?? "It"} is back to what it was`,
                  undoEntries(mine.map((entry) => entry.id)),
                )
              : takeBack(run)
          }
        >
          {ref ? "Undo" : "Undo all"}
        </Button>
      )}
      {!ref && !working && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Keep the changes and put this away"
          title="Keep the changes"
          onClick={() => seenRun(run.id)}
        >
          <X />
        </Button>
      )}
    </div>
  );
}

/** In a cell the agent changed, for as long as the line above the table stands. */
export function CellMark({ data, rec, path }: { data: Data; rec: Rec; path: string }) {
  const run = useFresh(data);
  const all = run?.changes.get(rec.ref);
  // The name says it for the whole row, because what changed may be in a column that is hidden.
  const change = path === "name" ? all?.at(-1) : changeAt(run, rec.ref, path);
  if (!all || !change) return null;
  const field = fieldAt(data, rec.kind, path);
  const before = field ? textOf(data, field, change.from) : "";
  const names = [
    ...new Set(
      all.flatMap((one) => fieldAt(data, rec.kind, one.field ?? "")?.name.toLowerCase() ?? []),
    ),
  ].join(", ");
  return (
    <span
      title={
        path === "name"
          ? `${whoName(change.who)} changed ${names}`
          : `${whoName(change.who)}, ${before ? `before: ${before}` : "it was empty"}`
      }
      className="absolute top-0 right-0 size-0 border-t-6 border-l-6 border-t-icon border-l-transparent"
    >
      <span className="sr-only">, changed by {whoName(change.who)}</span>
    </span>
  );
}

// ---------------------------------------------------------------- every change, before and after

export function RunWindow({ id, refs }: { id: string | undefined; refs: string[] | undefined }) {
  const data = useCrm();
  const run = runsIn(data).find((one) => one.id === id) ?? runsIn(data)[0];
  if (!run) return null;
  const left = recordsIn(data, run).filter((rec) => !refs || refs.includes(rec.ref));
  return (
    <Dialog open onOpenChange={(open) => !open && closeOverlay()}>
      <DialogContent className="flex max-h-[min(44rem,calc(100dvh-1rem))] max-w-[calc(100%-1rem)] flex-col sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{run.asked || `What ${whoName(run.who)} changed`}</DialogTitle>
          <DialogDescription>
            {run.undone
              ? "Everything is back to what it was."
              : `${whoName(run.who)} changed ${count(run.values, "value")} on ${where(data, run)}${
                  run.added
                    ? ` and added ${count(run.added, "task or note", "tasks and notes")}`
                    : ""
                }.`}
          </DialogDescription>
        </DialogHeader>
        {left.length > 0 && (
          <ul className="@container -mx-(--space-4) min-h-0 flex-1 overflow-y-auto border-y border-hair px-(--space-4)">
            {left.map((rec) => (
              <Changed
                key={rec.ref}
                data={data}
                rec={rec}
                entries={run.changes.get(rec.ref) ?? []}
              />
            ))}
          </ul>
        )}
        <DialogFooter>
          {!run.undone && !refs && (
            <Button
              data-changes
              variant="outline"
              onClick={() => {
                takeBack(run);
                closeOverlay();
              }}
            >
              <Undo2 data-icon="inline-start" />
              Undo all
            </Button>
          )}
          <Button
            onClick={() => {
              if (!refs) seenRun(run.id);
              closeOverlay();
            }}
          >
            {refs || run.undone ? "Done" : "Keep the changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Changed({ data, rec, entries }: { data: Data; rec: Rec; entries: Entry[] }) {
  return (
    <li className="group/item flex gap-(--space-3) border-hair py-(--space-3) not-first:border-t">
      <RecordMark rec={rec} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <button
          type="button"
          onClick={() => {
            closeOverlay();
            openRecord(rec.ref);
          }}
          className="max-w-full self-start truncate rounded-sm font-medium outline-none hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px] focus-visible:ring-2 focus-visible:ring-ring"
        >
          {rec.name}
        </button>
        <dl className="flex flex-col gap-1">
          {entries.map((entry) => {
            const field = entry.field ? fieldAt(data, rec.kind, entry.field) : undefined;
            if (!field || !entry.field) return null;
            const [from, to] = [textOf(data, field, entry.from), textOf(data, field, entry.to)];
            // Somebody changed it after the agent did, so there is nothing to take back.
            const later = !same(valueOf(data, { key: rec.ref, rec }, entry.field), entry.to);
            return (
              <div key={entry.id} className="flex min-w-0 items-baseline gap-2">
                <dt className="w-28 shrink-0 truncate text-text-2 @max-md:w-20">{field.name}</dt>
                <dd className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  <span className="truncate text-text-3">{from || "Empty"}</span>
                  <ArrowRight aria-label="to" className="size-3 shrink-0 self-center text-icon" />
                  <span className="min-w-0 truncate">{to || "Empty"}</span>
                </dd>
                {later ? (
                  <span className="shrink-0 text-text-3">Changed since</span>
                ) : (
                  <button
                    data-changes
                    type="button"
                    aria-label={`Undo ${field.name.toLowerCase()} of ${rec.name}`}
                    onClick={() =>
                      told(`${field.name} is back to what it was`, undoEntries([entry.id]))
                    }
                    className="shrink-0 rounded-sm text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    Undo
                  </button>
                )}
              </div>
            );
          })}
        </dl>
      </div>
    </li>
  );
}
