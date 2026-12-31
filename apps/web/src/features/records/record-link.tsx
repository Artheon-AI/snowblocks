import type { MouseEvent } from "react";

import { hasPage } from "@/lib/kinds";
import { changesPlace, recordPlace } from "@/lib/place";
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

/**
 * Of which kind a record is. A link that can lead to several says only that it is one of them, so
 * the record itself says more once it is read.
 */
export function useKind(kind: string, id: string) {
  const { records } = useSource();
  return useOf(records, id, () => records.get(id)?.kind) ?? kind;
}

/**
 * What makes a link open a record, or lead to the page of a change. With ⌘ or Ctrl that opens in a
 * tab of its own. Nothing for a kind without pages, whose name is then no link.
 */
export function useRecordLink(kind: string, id: string, how: Opening = {}) {
  const { open } = useSource();
  if (kind !== "changes" && !hasPage(kind)) return {};
  return {
    href: `?page=${kind === "changes" ? changesPlace(id) : recordPlace(kind, id)}`,
    onClick(event: MouseEvent) {
      event.preventDefault();
      event.stopPropagation();
      open(kind, id, { ...how, separate: event.metaKey || event.ctrlKey });
    },
  };
}
/** Another record by its name, which opens it if it has a page. */
export function RecordLink({
  kind: said,
  id,
  mark = false,
  className,
  tabIndex,
}: {
  kind: string;
  id: string;
  /** Its sign stands before the name. */
  mark?: boolean;
  className?: string;
  tabIndex?: number;
}) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  const kind = useKind(said, id);
  // It has no page before it is saved.
  const isNew = newName(id) !== undefined;
  const page = useRecordLink(kind, id);
  const link = isNew ? {} : page;
  return (
    <a
      {...link}
      {...(tabIndex !== undefined && { tabIndex })}
      className={cn(
        "rounded-sm",
        (isNew || "href" in link) &&
          "hover:underline hover:decoration-foreground/40 hover:underline-offset-[3px]",
        mark && "inline-flex max-w-full min-w-0 items-center gap-1.5",
        className,
      )}
    >
      {mark && <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />}
      <NameOf id={id} {...(mark && { className: "truncate" })} />
    </a>
  );
}
