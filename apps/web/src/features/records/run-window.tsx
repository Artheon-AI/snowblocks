import { Dialog } from "@base-ui/react/dialog";
import { ArrowRight, Undo2 } from "lucide-react";
import { useMemo, useState, type ComponentProps, type ReactNode } from "react";

import { FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { Scrim } from "@/components/window";
import { cn } from "@/lib/utils";
import { textOf } from "@/sync/records/columns";
import type { RunRecord, RunValue } from "@/sync/records/types";
import { useFields, useOf, useRun, useShown } from "@/sync/records/use-records";
import { changeOf, partsOf, small, type Part } from "./changes";
import { NameOf, useRecordLink } from "./record-link";
import { RecordMark } from "./record-mark";
import { useDone, useUndoing, type RunShown } from "./run-line";
import { amountIn } from "./sentence";
import { useSource, wordsOf } from "./source";
import { useRunChanges } from "./use-run-changes";

type Props = { close: () => void } & Pick<ComponentProps<typeof FormWindow>, "finalFocus">;

/** Each value that an agent changed, before and after, with the way back. */
export function RunWindow({ shown, ...props }: Props & { shown: RunShown }) {
  const { about } = shown;
  return about ? <OfRecord {...shown} {...props} about={about} /> : <OfRun {...shown} {...props} />;
}

/** Everything of the run that is left. */
function OfRun({ run, who, close, finalFocus }: Props & RunShown) {
  const { records, canEdit } = useSource();
  const { read, failed, isReading, more, retry } = useRunChanges(records, run);
  const { done } = useDone();
  const isUndoing = useUndoing(run);
  const did = read?.did ?? [];
  const isLeft = !read || did.length > 0;
  const canUndo =
    !!read && (!!read.next || read.records.some((one) => one.what || one.values.some(standing)));
  return (
    <Changes
      {...{ who, finalFocus }}
      description={
        !read
          ? "Every value before and after."
          : isLeft
            ? `${who} ${done(did)}.`
            : "Everything is back to what it was."
      }
      actions={
        <>
          {isLeft && canUndo && canEdit && (
            <Button
              variant="outline"
              className="max-sm:h-11"
              disabled={isUndoing}
              focusableWhenDisabled
              onClick={() => {
                records.undoRun({ run, agent: who, did });
                close();
              }}
            >
              <Undo2 aria-hidden />
              {isUndoing ? "Undoing…" : "Undo all"}
            </Button>
          )}
          <Button
            className="max-sm:h-11"
            onClick={() => {
              if (isLeft) records.keepRun(run);
              close();
            }}
          >
            {isLeft ? "Keep the changes" : "Done"}
          </Button>
        </>
      }
    >
      {!read && !failed && (
        <p role="status" className="text-text-3">
          Loading…
        </p>
      )}
      {!!read?.records.length && (
        <List>
          {read.records.map((one) => (
            <Changed key={one.id} {...{ run, one, close }} />
          ))}
          {read.next && (
            <li className="border-t border-hair py-(--space-3)">
              <Button
                variant="ghost"
                size="sm"
                className="-ml-2.5 max-sm:h-11"
                disabled={isReading}
                focusableWhenDisabled
                onClick={more}
              >
                {isReading ? "Loading…" : "Show more"}
              </Button>
            </li>
          )}
        </List>
      )}
      {failed && (
        <div className="flex items-center justify-between gap-2">
          <p role="alert">Could not load this.</p>
          <Button variant="outline" size="sm" className="max-sm:h-11" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
    </Changes>
  );
}

/** What it did to one record. The record says it already, so nothing is asked for. */
function OfRecord({
  run,
  who,
  about: { kind, id },
  close,
  finalFocus,
}: Props & RunShown & { about: NonNullable<RunShown["about"]> }) {
  const { records } = useSource();
  const { done } = useDone();
  const line = useRun(records, id);
  const now = line?.run === run ? line.values : undefined;
  const [last, setLast] = useState(now);
  if (now && now !== last) setLast(now);
  // Where another line took its place, what this one said is as true as before.
  const isOver = records.isRunOver(run);
  const values = now ?? (isOver ? last : last?.filter((one) => !standing(one))) ?? [];
  const count = { kind, values: values.length, records: 1, added: 0, deleted: 0, restored: 0 };
  return (
    <Changes
      {...{ who, finalFocus }}
      description={
        !values.length
          ? "Everything is back to what it was."
          : now || isOver
            ? `${who} ${done([count])}.`
            : "The rest was changed since, so it stays."
      }
      actions={
        <Button className="max-sm:h-11" onClick={close}>
          Done
        </Button>
      }
    >
      {values.length > 0 && (
        <List>
          <Changed {...{ run, close }} one={{ kind, id, values }} />
        </List>
      )}
    </Changes>
  );
}

function Changes({
  who,
  description,
  actions,
  children,
  finalFocus,
}: {
  who: string;
  description: string;
  actions: ReactNode;
  children: ReactNode;
} & Pick<Props, "finalFocus">) {
  return (
    <FormWindow
      title={`What ${who} changed`}
      {...{ description, finalFocus }}
      isSheet
      closes
      className="overflow-y-visible sm:max-h-[min(44rem,calc(100dvh-1rem))] sm:max-w-2xl"
    >
      {children}
      <div className="flex justify-end gap-2 max-sm:*:flex-1">{actions}</div>
    </FormWindow>
  );
}
const List = ({ children }: { children: ReactNode }) => (
  <ul className="@container -mx-(--space-4) min-h-0 flex-1 overflow-y-auto border-y border-hair px-(--space-4)">
    {children}
  </ul>
);

/** What it changed first comes first, and what it changed at once as the details have it. */
function inOrder(values: RunValue[], fields: { field: string }[]) {
  const place = ({ field }: RunValue) => fields.findIndex((is) => is.field === field);
  return values.toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at) || place(a) - place(b));
}

const standing = ({ stands }: RunValue) => stands;
const whole: Record<string, string> = {
  ...{ added: "Added", deleted: "Moved to the trash", restored: "Brought back" },
};

function Changed({
  run,
  one: { kind, id, what, values },
  close,
}: {
  run: string;
  one: RunRecord;
  close: () => void;
}) {
  const { records } = useSource();
  const { fields } = useFields(records, kind);
  const name = useOf(records, id, () => records.called(id));
  const link = useRecordLink(kind, id);
  // Whatever a value leads to has a name of its own.
  const links = useMemo(
    () => [
      ...new Set(
        values.flatMap(({ parts }) =>
          parts.flatMap(({ before, after }) =>
            [before, after].flatMap((value) =>
              typeof value === "object" && value !== null && "id" in value ? [textOf(value)] : [],
            ),
          ),
        ),
      ),
    ],
    [values],
  );
  useShown(records, links);
  return (
    <li className="group/item flex gap-(--space-3) border-hair py-(--space-3) not-first:border-t">
      <RecordMark {...{ kind, name }} />
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <a
          href={link.href}
          onClick={(event) => {
            if (!link.onClick) return;
            close();
            link.onClick(event);
          }}
          className={cn(
            "max-w-full self-start truncate rounded-sm font-medium",
            link.href &&
              "hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]",
          )}
        >
          <NameOf id={id} />
        </a>
        {what && (
          <div className="flex min-w-0 items-baseline gap-2">
            <p className="min-w-0 flex-1 text-text-2">{whole[what] ?? "Changed"}</p>
            <Undo {...{ run, kind, id, what }} label={`Undo ${name ?? "it"}`} />
          </div>
        )}
        {fields && values.length > 0 && (
          <dl className="flex flex-col gap-1 max-sm:gap-0">
            {inOrder(values, fields).map((value) => {
              const field = fields.find((is) => is.field === value.field);
              const label = field?.name ?? "Another field";
              const parts = partsOf(changeOf(value), fields, records.words(kind));
              return (
                <div key={value.field} className="flex min-w-0 items-baseline gap-2">
                  <dt title={label} className="w-28 shrink-0 truncate text-text-2 @max-md:w-20">
                    {label}
                  </dt>
                  <dd className="flex min-w-0 flex-1 flex-col gap-0.5">
                    {parts.map((part, at) => (
                      <Replaced key={at} part={part} />
                    ))}
                  </dd>
                  {value.stands ? (
                    <Undo
                      {...{ run, kind, id }}
                      field={value.field}
                      label={`Undo ${small(label)} of ${name ?? "it"}`}
                    />
                  ) : (
                    <span className="shrink-0 text-text-3 max-sm:py-2.5">Changed since</span>
                  )}
                </div>
              );
            })}
          </dl>
        )}
      </div>
    </li>
  );
}
function Undo({
  run,
  kind,
  id,
  field,
  what,
  label,
}: {
  run: string;
  kind: string;
  id: string;
  field?: string;
  what?: string;
  label: string;
}) {
  const { records, canEdit } = useSource();
  const isUndoing = useUndoing(run, { record: id, ...(field && { field }) });
  if (!canEdit) return null;
  return (
    <button
      type="button"
      aria-label={label}
      aria-disabled={isUndoing}
      onClick={() => {
        if (!isUndoing)
          records.undoPart(run, {
            ...{ kind, record: id },
            ...(field && { field }),
            ...(what && { what }),
          });
      }}
      className="shrink-0 rounded-sm text-text-2 hover:text-foreground aria-disabled:opacity-45 max-sm:min-h-11 max-sm:min-w-11 max-sm:text-right"
    >
      Undo
    </button>
  );
}

/** A value before and after. Of several it says which one came or went. */
function Replaced({ part }: { part: Part }) {
  const { did, before, after, at, what, along = [], isInPart } = part;
  // The first words are the same, and something further down is not.
  if (isInPart && before === after) return <Says part={part} text={after} />;
  if (did === "added" || did === "removed")
    return (
      <span className="flex min-w-0 items-baseline gap-1.5">
        <span className="shrink-0 text-text-3">{did === "added" ? "Added" : "Removed"}</span>
        <Says part={part} text={after || before} />
      </span>
    );
  return (
    <span className="flex min-w-0 items-baseline gap-1.5">
      {at && <span className="shrink-0 text-text-3 first-letter:uppercase">{what}</span>}
      <Says part={part} text={before} className="text-text-3" />
      <ArrowRight aria-label="to" className="size-3 shrink-0 self-center text-icon" />
      <Says part={part} text={after} />
      {along.map((one) => (
        <span key={one.is.field} className="flex min-w-0 gap-1 text-text-3">
          {one.before} <Says part={one} text={one.text} />
        </span>
      ))}
    </span>
  );
}
function Says({
  part: { is },
  text,
  className = "",
}: {
  part: Pick<Part, "is">;
  text: string;
  className?: string;
}) {
  const source = useSource();
  if (!text) return <span className="shrink-0 text-text-3">Empty</span>;
  if (is.type === "link")
    return <NameOf id={text} className={`min-w-0 truncate ${className}`} missing="Erased" />;
  const words = amountIn(is, text) ?? (wordsOf(source, is, text) || "Something that is gone");
  return (
    <span title={words} className={`min-w-0 truncate ${className}`}>
      {words}
    </span>
  );
}

/** Shows the window as long as somebody wants to see it, also once the line that opened it is gone. */
export function RunWindows({ shown, close, finalFocus }: Props & { shown: RunShown | undefined }) {
  const [last, setLast] = useState(shown);
  if (shown && shown !== last) setLast(shown);
  return (
    <Dialog.Root open={!!shown} onOpenChange={(open) => !open && close()}>
      <Dialog.Portal>
        <Scrim />
        {last && (
          <RunWindow
            key={`${last.run} ${last.about?.id}`}
            shown={last}
            {...{ close, finalFocus }}
          />
        )}
      </Dialog.Portal>
    </Dialog.Root>
  );
}
