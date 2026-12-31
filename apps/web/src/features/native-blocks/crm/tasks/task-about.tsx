import { useCallback, useSyncExternalStore } from "react";

import { RecordLink } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import { useOf } from "@/sync/records/use-records";
import type { TaskData } from "./tasks-of";

/** The first record that a task is about, as a link, and how many more there are. */
export function TaskAbout({
  about: [first, ...more],
  className,
}: {
  about: NonNullable<TaskData["about"]>;
  className?: string;
}) {
  const { records } = useSource();
  const isTrashed = useOf(
    records,
    first?.id ?? "",
    () => !!records.get(first?.id ?? "")?.trashed_at,
  );
  if (!first) return null;
  return (
    <span
      title={isTrashed ? "In the trash" : undefined}
      className={cn(
        "flex max-w-full min-w-16 shrink-[2] items-center gap-1 text-text-2",
        isTrashed && "opacity-60",
        className,
      )}
    >
      <RecordLink {...first} mark />
      {isTrashed && <span className="sr-only">, in the trash</span>}
      {more.length > 0 && <span className="shrink-0 text-text-3">+{more.length}</span>}
    </span>
  );
}

/**
 * The same on the page of one of these records: the first one that is not in the trash, and nothing
 * if that is the one of the page. A narrow column has no room for it.
 */
export function AboutElsewhere({
  about,
  without,
}: {
  about: NonNullable<TaskData["about"]>;
  /** The record of the page. */
  without: string;
}) {
  const { records } = useSource();
  const watch = useCallback(
    (changed: () => void) => {
      const stops = about.map(({ id }) => records.watch(id, changed));
      return () => stops.forEach((stop) => stop());
    },
    [records, about],
  );
  const isThere = (id: string) => !records.get(id)?.trashed_at && !records.isMissing(id);
  const first = useSyncExternalStore(
    watch,
    () => about.find(({ id }) => isThere(id))?.id ?? about[0]?.id,
  );
  if (first === undefined || first === without) return null;
  const rest = about.filter(({ id }) => id !== first && id !== without);
  return (
    <TaskAbout
      about={[...about.filter(({ id }) => id === first), ...rest]}
      className="@max-lg:hidden"
    />
  );
}
