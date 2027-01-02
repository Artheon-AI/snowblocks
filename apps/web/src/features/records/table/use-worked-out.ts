import { useCallback, useEffect, useSyncExternalStore } from "react";

import { linkedFrom } from "@/features/records/way";
import type { RecordsOfPage } from "@/sync/records/records";

/**
 * Reads what the server works out only for a record itself, such as the open deals of a company,
 * where columns of other records show it. All of those rows ask together.
 */
export function useWorkedOut(
  records: RecordsOfPage,
  kind: string,
  /** The rows in sight. */
  ids: string[],
  columns: string[],
) {
  const needing = columns.filter((column) => {
    const { via } = records.column({ kind, column })!;
    return !!via && records.isWorkedOut(via);
  });
  // All of these are about the same few records, so each of those is named once.
  const [rows, names] = [needing.length ? ids.join("\n") : "", needing.join("\n")];
  const watch = useCallback(
    (changed: () => void) => {
      const stops = rows.split("\n").map((id) => records.watch(id, changed));
      return () => stops.forEach((stop) => stop());
    },
    [records, rows],
  );
  const there = useSyncExternalStore(watch, () => {
    if (!rows) return "";
    const all = rows
      .split("\n")
      .flatMap((id) =>
        names.split("\n").map((column) => linkedFrom(records, { kind, id, column })),
      );
    return [...new Set(all.filter(Boolean))].join("\n");
  });
  useEffect(() => (there ? records.showItself(there.split("\n")) : undefined), [records, there]);
}
