import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { isPointer } from "@/sync/records/entries";
import type { Entry, Pointer } from "@/sync/records/types";
import { useActs } from "@/sync/records/use-records";
import { deletedBy } from "./deleted";
import { useSource } from "./source";

const none: Entry[] = [];

/**
 * The entries as this person sees them now. What they or somebody else deleted goes before the
 * server has answered again, and what they opened stays until they close it, also once it is
 * about somebody else.
 */
export function useAsSeen(timeline: object, entries: Entry[] = none) {
  const { records, onTimeline } = useSource();
  const acts = useActs(records);
  const [opened, setOpened] = useState<Pointer[]>([]);
  const pointers = useMemo(() => entries.filter(isPointer), [entries]);
  const all = useMemo(
    () => [...new Map([...pointers, ...opened].map((one) => [one.id, one])).values()],
    [pointers, opened],
  );
  const watch = useCallback(
    (changed: () => void) => {
      const stops = all.map(({ id }) => records.watch(id, changed));
      return () => stops.forEach((stop) => stop());
    },
    [records, all],
  );
  const isOut = ({ kind, id }: Pointer) => {
    const [rule, now] = [onTimeline[kind], records.seen(id)];
    if (!rule || records.isMissing(id)) return true;
    return !!now && (!!now.trashed_at || rule.isIn?.(now) === false);
  };
  const out = useSyncExternalStore(watch, () =>
    all
      .filter(isOut)
      .map(({ id }) => id)
      .join(" "),
  );
  const gone = useMemo(() => {
    const ids = pointers.map(({ id }) => id);
    const deleted = Object.keys(onTimeline).flatMap((kind) => [
      ...deletedBy(acts, kind, { list: timeline, ids }),
    ]);
    return new Set([...out.split(" "), ...deleted]);
  }, [acts, onTimeline, out, pointers, timeline]);
  // One that comes back is closed.
  if (opened.some(({ id }) => gone.has(id))) setOpened(opened.filter(({ id }) => !gone.has(id)));
  const seen = useMemo(() => {
    const isThere = (entry: Entry) => !isPointer(entry) || !gone.has(entry.id);
    const there = entries.filter(isThere);
    const known = new Set(pointers.map(({ id }) => id));
    for (const one of opened) {
      if (known.has(one.id) || !isThere(one)) continue;
      const at = there.findIndex((entry) => Date.parse(entry.at) < Date.parse(one.at));
      there.splice(at < 0 ? there.length : at, 0, one);
    }
    return there;
  }, [entries, pointers, opened, gone]);
  return {
    seen,
    isOpen: (one: Pointer) => opened.some(({ id }) => id === one.id),
    setOpen: (one: Pointer, isOpen: boolean) =>
      setOpened((now) => [...now.filter(({ id }) => id !== one.id), ...(isOpen ? [one] : [])]),
    closeAll: () => setOpened([]),
  };
}
