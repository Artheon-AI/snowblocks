import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import type { RecordKind } from "@/lib/place";
import { pathsOf } from "@/sync/records/paths";
import type { RecordsOfPage } from "@/sync/records/records";
import { useFields } from "@/sync/records/use-records";
import { recordKinds } from "./kinds";

/** The kinds whose fields the table of a kind needs: its own, and those that its cells can show. */
export function useNeeded(records: RecordsOfPage, kind: RecordKind) {
  const { fields } = useFields(records, kind);
  const borrows = Object.values(recordKinds[kind].cells.borrows ?? {});
  return [...new Set([kind, ...[...borrows, ...pathsOf(fields)].map((one) => one.kind)])];
}

/** Whether the fields of all these kinds are known, or could not be read. */
export function useAllFields(records: RecordsOfPage, all: string[]) {
  const names = all.join(" ");
  const watch = useCallback((changed: () => void) => records.watch("fields", changed), [records]);
  const missing = useSyncExternalStore(watch, () =>
    names
      .split(" ")
      .filter((kind) => !records.fields(kind))
      .join(" "),
  );
  const hasFailed = useSyncExternalStore(watch, () =>
    names.split(" ").some((kind) => records.hasNoFields(kind)),
  );
  // They are other ones after somebody changed a field, and what shows them is drawn again.
  useSyncExternalStore(watch, records.fieldsAt);
  const learn = () => missing.split(" ").forEach((kind) => kind && void records.learn(kind));
  const onMissing = useEffectEvent(learn);
  useEffect(() => onMissing(), [records, names]);
  return { isKnown: !missing, hasFailed, learn };
}
