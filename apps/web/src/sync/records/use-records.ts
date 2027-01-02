import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";

import { useDesktop } from "@/lib/desktop";
import { handsHere } from "@/lib/hands";
import { useToday } from "@/lib/today";
import { transfersOf } from "@/sync/transfers/transfers";
import { workKey, type Work } from "@/sync/work";
import type { At } from "./edits";
import type { Found } from "./hits";
import { createRecords, type RecordsOfPage } from "./records";
import { requestsOf } from "./requests";
import type { About, Aside, Field, Kind, Query } from "./types";
import { ownJobsOf, undosOf, watchOwnJobs } from "./undos";
import type { Place, Uses } from "./uses";
import { writingsOf } from "./writings";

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
  const connection = useDesktop()?.connection;
  useLayoutEffect(() => {
    if (known) return;
    const own = JSON.parse(scope) as typeof context;
    // React can run this twice, and two of them would both save what is kept.
    if (cache.getQueryData<Work>(workKey(own))?.records) return;
    const change = (changes: Partial<Work>) =>
      cache.setQueryData<Work>(workKey(own), (work) => work && { ...work, ...changes });
    const refused = () => records.wake();
    const requests = requestsOf(client, own, refused);
    const records: RecordsOfPage = createRecords(kinds, requests, {
      restored: () => change({ restored: true }),
      unsaved: (unsaved, waiting) => change({ unsaved, waiting }),
      undos: undosOf(own),
      own: ownJobsOf(own),
      me: own.actor.account_id,
      writings: { ...writingsOf(own), write: requests.write },
      transfers: transfersOf({ client, workspace: own, refused }, connection),
      hands: handsHere(),
    });
    change({ records });
    records.writing.load();
  }, [cache, client, connection, kinds, known, scope]);
  // The page that follows changes can be another one than the page that was here first.
  useEffect(() => {
    known?.follow(wake);
  });
  useEffect(() => known && watchOwnJobs(() => known.large.closedElsewhere()), [known]);
  // A phone can end a page that is out of sight without another word.
  useEffect(() => {
    if (!known) return;
    const flush = () => {
      known.writing.flush();
      known.draft.flush();
    };
    const hidden = () => document.hidden && flush();
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", hidden);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", hidden);
    };
  }, [known]);
}

/** When a record was opened last, and whether that was right after the one before. */
let opened = -Infinity;
let isPassing: boolean | undefined;
/** Show what belongs to an open record. Whoever goes on to the next one at once asks for nothing. */
function showCalmly(show: () => () => void) {
  if (isPassing === undefined) {
    isPassing = performance.now() - opened < 400;
    opened = performance.now();
    // Everything of one record comes in the same moment.
    queueMicrotask(() => (isPassing = undefined));
  }
  if (!isPassing) return show();
  let hide: (() => void) | undefined;
  const timer = setTimeout(() => (hide = show()), 150);
  return () => {
    clearTimeout(timer);
    hide?.();
  };
}

/** One list of records, up to date for as long as this is on screen. */
export function useList(
  records: RecordsOfPage,
  query: Query,
  /** It is about a record that can be passed by. */
  isOfOne = false,
) {
  const list = records.list(query);
  useEffect(() => (isOfOne ? showCalmly(() => list.show()) : list.show()), [list, isOfOne]);
  return { list, ...useSyncExternalStore(list.watch, list.get) };
}
/** Several lists at once, such as one for each kind. It gives the same until one of them changes. */
export function useLists(
  records: RecordsOfPage,
  queries: Query[],
  /** They are about a record that can be passed by. */
  isOfOne = false,
) {
  const wanted = JSON.stringify(queries);
  const all = useMemo(() => {
    const lists = (JSON.parse(wanted) as Query[]).map((query) => records.list(query));
    const read = () => lists.map((list) => ({ list, now: list.get() }));
    let last = read();
    let given = last.map(({ list, now }) => ({ list, ...now }));
    return {
      get: () => {
        const next = read();
        if (next.some(({ now }, at) => now !== last[at]!.now)) {
          last = next;
          given = next.map(({ list, now }) => ({ list, ...now }));
        }
        return given;
      },
      watch: (changed: () => void) => {
        const stops = lists.map((list) => list.watch(changed));
        return () => stops.forEach((stop) => stop());
      },
      show() {
        const hides = lists.map((list) => list.show());
        return () => hides.forEach((hide) => hide());
      },
    };
  }, [records, wanted]);
  useEffect(() => (isOfOne ? showCalmly(() => all.show()) : all.show()), [all, isOfOne]);
  return useSyncExternalStore(all.watch, all.get);
}
/**
 * The list that somebody sorts, filters and searches. The rows of the last one stay until there is
 * an answer about the new one, so nothing blinks while they type. `isReading` is true meanwhile,
 * and `list` is the one that the rows are of. Not for a list that belongs to another page, whose
 * rows would be wrong here.
 */
export function useChangingList(records: RecordsOfPage, query: Query) {
  const now = useList(records, query);
  const [last, setLast] = useState({ records, list: now.list });
  const before = useSyncExternalStore(last.list.watch, last.list.get);
  const isOther = last.records !== records || last.list.query.kind !== query.kind;
  if (last.list !== now.list && (isOther || !now.isReading)) setLast({ records, list: now.list });
  if (isOther || !now.isReading) return now;
  return { list: last.list, ...before, isReading: true };
}
const nowhere: Found = { hits: [], failed: false };
/** The cells of a table in which its search stands. Without a query nobody looks for anything. */
export function useHits(records: RecordsOfPage, query: Query | undefined) {
  const hits = query && records.hits(query);
  useEffect(() => hits?.show(), [hits]);
  const found = useSyncExternalStore(
    (changed) => hits?.watch(changed) ?? (() => {}),
    () => hits?.get() ?? nowhere,
  );
  return { ...found, readAll: () => hits?.all() ?? Promise.resolve(), retry: () => hits?.retry() };
}
/** What happened, up to date for as long as this is on screen. */
export function useTimeline(records: RecordsOfPage, about: About) {
  const timeline = records.timeline(about);
  const isOfOne = !!about.kind;
  useEffect(() => (isOfOne ? showCalmly(timeline.show) : timeline.show()), [timeline, isOfOne]);
  return { timeline, ...useSyncExternalStore(timeline.watch, timeline.get) };
}
/**
 * The same where somebody chooses what shows. The entries of the last choice stay until there is an
 * answer about the new one.
 */
export function useChangingTimeline(records: RecordsOfPage, about: About) {
  const now = useTimeline(records, about);
  const key = JSON.stringify([about.kind, about.id, about.fields]);
  const [last, setLast] = useState({ records, key, timeline: now.timeline });
  const before = useSyncExternalStore(last.timeline.watch, last.timeline.get);
  const isOther = last.records !== records || last.key !== key;
  const isKnown = !!now.entries || now.failed;
  if (last.timeline !== now.timeline && (isOther || isKnown))
    setLast({ records, key, timeline: now.timeline });
  if (isOther || isKnown) return { ...now, isBefore: false };
  return { timeline: last.timeline, ...before, isBefore: last.timeline !== now.timeline };
}
/** Keep these records up to date for as long as this is on screen. */
export function useShown(records: RecordsOfPage, ids: string[]) {
  // A name can have a space in it, see `newText`.
  const all = ids.join("\n");
  useEffect(() => records.show(all ? all.split("\n") : []), [records, all]);
}
/** Whether a cell shows a long text that is not there yet, which is read while this is on screen. */
export function useLacking(records: RecordsOfPage, at: At) {
  const { is } = useColumn(records, at)!;
  const isLong = is.type === "text" && is.lines;
  useEffect(() => (isLong ? records.showWhole([at.id]) : undefined), [records, at.id, isLong]);
  return useOf(records, at.id, () => records.lacks(at));
}
/** One cell. Whatever uses it is drawn again only when this very cell says something else. */
export const useCell = (records: RecordsOfPage, at: At) =>
  useSyncExternalStore(
    (changed) => records.watch(at.id, changed),
    () => records.cell(at),
  );
/** What the records of a kind can say. Nothing until the server answered. */
export function useFields(records: RecordsOfPage, kind: string) {
  const fields = useSyncExternalStore(
    (changed) => records.watch("fields", changed),
    () => records.fields(kind),
  );
  const failed = useSyncExternalStore(
    (changed) => records.watch("fields", changed),
    () => records.hasNoFields(kind),
  );
  useEffect(() => {
    if (!records.fields(kind)) void records.learn(kind);
  }, [records, kind]);
  return { fields, failed };
}
/** What a cell is about, also after somebody changed the options that it can have. */
export const useColumn = (records: RecordsOfPage, at: Pick<At, "kind" | "column">) =>
  useSyncExternalStore(
    (changed) => records.watch("fields", changed),
    () => records.column(at),
  );
/** A part of one record, or nothing while it is not there. */
export const useOf = <T extends string | number | boolean | undefined>(
  records: RecordsOfPage,
  id: string,
  part: () => T,
) => useSyncExternalStore((changed) => records.watch(id, changed), part);
/** What a cell says beside its value, in the time zone of the workspace. */
export function useAside(records: RecordsOfPage, at: At, zone: string) {
  // What is long or late today was not yesterday.
  useToday(zone);
  // A text stays the same, so the cell is drawn again only when it says something else.
  const said = useOf(records, at.id, () => {
    const aside = records.aside(at, zone);
    return aside && JSON.stringify(aside);
  });
  return useMemo(() => (said ? (JSON.parse(said) as Aside) : undefined), [said]);
}
/** One record with what this person did to it. */
export const useSeen = (records: RecordsOfPage, id: string) =>
  useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => records.seen(id),
  );
/** The cells of a record with something that is not known to be saved. */
export const useOpen = (records: RecordsOfPage, id: string) =>
  useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => records.open(id),
  );
/** The cells with something that waits for this person. */
export const useNeeding = (records: RecordsOfPage) =>
  useSyncExternalStore(records.watchNeeding, records.needing);
/** What an agent changed on a record, as long as somebody has a line about it. */
export const useRun = (records: RecordsOfPage, id: string) =>
  useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => records.run(id),
  );
/** What an agent made of the value in a cell, as long as somebody has a line about it. */
export const useMarked = (records: RecordsOfPage, at: At) =>
  useSyncExternalStore(
    (changed) => records.watch(at.id, changed),
    () => records.marked(at),
  );
/** The same for everything on a record. */
export const useMarks = (records: RecordsOfPage, id: string) =>
  useSyncExternalStore(
    (changed) => records.watch(id, changed),
    () => records.marks(id),
  );
/** What the newest agent of this person changed, until they are done with it. */
export const useOwnRun = (records: RecordsOfPage) =>
  useSyncExternalStore(records.watchRun, records.ownRun);
/** What this person did to whole records or took back on this page. */
export const useActs = (records: RecordsOfPage) =>
  useSyncExternalStore(records.watchActs, records.acts);
/** What the server changes in records of this kind right now, by itself and for whomever. */
export const useRunningJob = (records: RecordsOfPage, kind: string) =>
  useSyncExternalStore(records.watchJobs, () => records.jobs.running(kind));
/** Everything about one of those, read for as long as this is on screen. */
export function useJob(records: RecordsOfPage, id: string | undefined) {
  useEffect(() => (id ? records.jobs.follow(id) : undefined), [records, id]);
  return useSyncExternalStore(records.watchJobs, () => (id ? records.jobs.get(id) : undefined));
}
/** What is known of a field that somebody deleted while this page had it. Nothing once it is back. */
export const useGoneField = (records: RecordsOfPage, at: Pick<At, "kind" | "column">) =>
  useSyncExternalStore(
    (changed) => records.watch("fields", changed),
    () => records.goneField(at),
  );
/** On how many records of a kind each field of the team says something, while this is on screen. */
export function useFilled(records: RecordsOfPage, kind: string) {
  const filled = records.filled(kind);
  useEffect(() => filled.show(), [filled]);
  return useSyncExternalStore(filled.watch, filled.get);
}
/** How many records have each option of a choice, in all of these places together. */
export function useUses(records: RecordsOfPage, places: Place[]) {
  const wanted = JSON.stringify(places);
  const all = useMemo(() => {
    const counts = (JSON.parse(wanted) as Place[]).map((place) => records.uses(place));
    let [last, given]: [unknown[], Uses | undefined] = [counts.map(() => undefined), undefined];
    return {
      get: () => {
        const now = counts.map((one) => one.get().counted);
        if (now.every((one, at) => one === last[at])) return given;
        last = now;
        given = now.every((one) => !!one) ? {} : undefined;
        for (const one of given ? now : [])
          for (const [id, count] of Object.entries(one!)) given![id] = (given![id] ?? 0) + count;
        return given;
      },
      watch: (changed: () => void) => {
        const stops = counts.map((one) => one.watch(changed));
        return () => stops.forEach((stop) => stop());
      },
      show: () => {
        const hides = counts.map((one) => one.show());
        return () => hides.forEach((hide) => hide());
      },
    };
  }, [records, wanted]);
  useEffect(() => all.show(), [all]);
  return useSyncExternalStore(all.watch, all.get);
}
/** The fields of these kinds that are in the trash, and whether the server did not say them. */
export function useTrashedFields(records: RecordsOfPage, kinds: string) {
  const all = useMemo(() => {
    const names = kinds.split(" ");
    type Found = { kind: string; field: Field }[] | undefined;
    let [last, given]: [unknown[], Found] = [[], undefined];
    return {
      names,
      get: (): Found => {
        const now = names.map((kind) => records.trashedFields(kind));
        if (now.some((one, at) => one !== last[at]) || now.length !== last.length) {
          last = now;
          const found = now.flatMap(
            (fields, at) => fields?.map((field) => ({ kind: names[at]!, field })) ?? [],
          );
          given = now.includes(undefined) ? undefined : found;
        }
        return given;
      },
      learn: () => names.forEach((kind) => void records.learnTrashed(kind)),
    };
  }, [records, kinds]);
  const fields = useSyncExternalStore(records.watchTrashed, all.get);
  const failed = useSyncExternalStore(records.watchTrashed, () =>
    all.names.some((kind) => records.hasNoTrashed(kind)),
  );
  useEffect(() => {
    for (const kind of all.names) if (!records.trashedFields(kind)) void records.learnTrashed(kind);
  }, [records, all]);
  return { fields, failed, retry: all.learn };
}
