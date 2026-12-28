import type { MouseEvent } from "react";

import { changesPlace, recordPlace, type RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { useOf } from "@/sync/records/use-records";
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

/** What makes a link lead to the page of a record or of a change. With ⌘ or Ctrl that opens in a tab of its own. */
export function useRecordLink(kind: RecordKind | "changes", id: string, how: Opening = {}) {
  const { open } = useSource();
  return {
    href: `?page=${kind === "changes" ? changesPlace(id) : recordPlace(kind, id)}`,
    onClick(event: MouseEvent) {
      event.preventDefault();
      open(kind, id, { ...how, separate: event.metaKey || event.ctrlKey });
    },
  };
}
/** Another record by its name, which leads to its page. */
export function RecordLink({
  kind,
  id,
  className,
}: {
  kind: RecordKind;
  id: string;
  className?: string;
}) {
  return (
    <a
      {...useRecordLink(kind, id)}
      className={cn(
        "rounded-sm underline decoration-hair-3 underline-offset-[3px] hover:decoration-foreground",
        className,
      )}
    >
      <NameOf id={id} />
    </a>
  );
}
