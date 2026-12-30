import type { MouseEvent } from "react";

import { changesPlace, recordPlace, type RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { newName } from "@/sync/records/newcomers";
import { useOf } from "@/sync/records/use-records";
import { RecordMark } from "./record-mark";
import { useSource, type Opening } from "./source";

/** What another record is called now. */
export function NameOf({
  id,
  className,
  missing = "Erased",
}: {
  id: string;
  className?: string;
  /** Stands there once it was erased. */
  missing?: string;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const isMissing = useOf(records, id, () => records.isMissing(id));
  if (isMissing) return <span className={className}>{missing}</span>;
  if (name === undefined)
    return <span aria-label="Loading…" className="skeleton h-3 w-24 rounded-xs" />;
  return <span className={className}>{name}</span>;
}

/** What makes a link open a record, or lead to the page of a change. With ⌘ or Ctrl that opens in a tab of its own. */
export function useRecordLink(kind: RecordKind | "changes", id: string, how: Opening = {}) {
  const { open } = useSource();
  return {
    href: `?page=${kind === "changes" ? changesPlace(id) : recordPlace(kind, id)}`,
    onClick(event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      open(kind, id, { ...how, separate: event.metaKey || event.ctrlKey });
    },
  };
}
/** Another record by its name, which opens it. */
export function RecordLink({
  kind,
  id,
  mark = false,
  className,
  tabIndex,
}: {
  kind: RecordKind;
  id: string;
  /** Its sign stands before the name. */
  mark?: boolean;
  className?: string;
  tabIndex?: number;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const link = useRecordLink(kind, id);
  // It has no page before it is saved.
  const isNew = newName(id) !== undefined;
  return (
    <a
      {...(isNew ? {} : link)}
      {...(tabIndex !== undefined && { tabIndex })}
      className={cn(
        "rounded-sm hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]",
        mark && "inline-flex max-w-full min-w-0 items-center gap-1.5",
        className,
      )}
    >
      {mark && <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />}
      <NameOf id={id} {...(mark && { className: "truncate" })} />
    </a>
  );
}
