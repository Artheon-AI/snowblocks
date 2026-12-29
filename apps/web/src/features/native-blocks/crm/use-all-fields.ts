import { useCallback, useEffect, useEffectEvent, useSyncExternalStore } from "react";

import type { RecordsOfPage } from "@/sync/records/records";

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
  const learn = () => missing.split(" ").forEach((kind) => kind && void records.learn(kind));
  const onMissing = useEffectEvent(learn);
  useEffect(() => onMissing(), [records, names]);
  return { isKnown: !missing, hasFailed, learn };
}
