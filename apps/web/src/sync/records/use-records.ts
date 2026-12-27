import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useSyncExternalStore } from "react";

import { workKey, type Work } from "@/sync/work";
import type { At } from "./edits";
import { createRecords, type RecordsOfPage } from "./records";
import { requestsOf } from "./requests";
import type { Kind, Query } from "./types";

/**
 * Give the work of this membership its records. They go with it, so nothing of them is left when
 * the access ends.
 */
export function useRecordsOf(
  client: SnowblocksApiClient,
  context: components["schemas"]["WorkspaceContext"],
  kinds: Kind[],
  known: RecordsOfPage | undefined,
  /** Ask at once what changed. */
  wake: () => void,
) {
  const cache = useQueryClient();
  const scope = JSON.stringify(context);
  useLayoutEffect(() => {
    if (known) return;
    const own = JSON.parse(scope) as typeof context;
    const change = (changes: Partial<Work>) =>
      cache.setQueryData<Work>(workKey(own), (work) => work && { ...work, ...changes });
    const records = createRecords(
      kinds,
      requestsOf(client, own, () => records.wake()),
      {
        restored: () => change({ restored: true }),
        unsaved: (unsaved) => change({ unsaved }),
      },
    );
    change({ records });
  }, [cache, client, kinds, known, scope]);
  // The page that follows changes can be another one than the page that was here first.
  useEffect(() => {
    known?.follow(wake);
  });
}

/** One list of records, up to date for as long as this is on screen. */
export function useList(records: RecordsOfPage, query: Query) {
  const list = records.list(query);
  useEffect(() => list.show(), [list]);
  return { list, ...useSyncExternalStore(list.watch, list.get) };
}
/** Keep these records up to date for as long as this is on screen. */
export function useShown(records: RecordsOfPage, ids: string[]) {
  const all = ids.join(" ");
  useEffect(() => records.show(all ? all.split(" ") : []), [records, all]);
}
/** One cell. Whatever uses it is drawn again only when this very cell says something else. */
export const useCell = (records: RecordsOfPage, at: At) =>
  useSyncExternalStore(
    (changed) => records.watch(at.id, changed),
    () => records.cell(at),
  );
/** The cells with something that waits for this person. */
export const useNeeding = (records: RecordsOfPage) =>
  useSyncExternalStore(records.watchNeeding, records.needing);
