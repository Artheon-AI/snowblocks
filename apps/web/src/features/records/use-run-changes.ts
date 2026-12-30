import { useCallback, useEffect, useRef, useState } from "react";

import { isOver } from "@/sync/records/acts";
import type { RecordsOfPage } from "@/sync/records/records";
import type { RunCount, RunRecord } from "@/sync/records/types";

type Read = { did: RunCount[]; records: RunRecord[]; next: string | undefined };

/**
 * What is left of a run, record by record. It is read again once something else is left of it, or
 * once one of the records that are shown says something else.
 */
export function useRunChanges(records: RecordsOfPage, run: string) {
  const [read, setRead] = useState<Read>();
  const [failed, setFailed] = useState(false);
  const [isReading, setReading] = useState(false);
  /** Reads the next records, or everything that is shown again. */
  const go = useRef((_isMore: boolean) => Promise.resolve());
  useEffect(() => {
    let isHere = true;
    let isBusy = false;
    let isLate = false;
    let shown: Read | undefined;
    let known: string | undefined;
    let stops: (() => void)[] = [];
    /** Says something else whenever something else can be left. */
    const signs = () => {
      const own = records.ownRun();
      return JSON.stringify([
        own?.run === run ? own.did : 0,
        records.acts().filter((act) => act.target === run && isOver(act)).length,
        shown?.records.map(({ id }) => records.get(id)?.version),
      ]);
    };
    const check = () => {
      if (known !== undefined && signs() !== known) void again(false);
    };
    async function readAll(isMore: boolean): Promise<Read | undefined> {
      const before = isMore ? (shown?.records ?? []) : [];
      const all = [...before];
      let cursor = isMore ? shown?.next : undefined;
      for (;;) {
        const answer = await records.readRun(run, cursor);
        if (!answer) return undefined;
        const { did, next } = answer;
        const has = new Set(all.map(({ id }) => id));
        all.push(...answer.records.filter(({ id }) => !has.has(id)));
        cursor = next ?? undefined;
        if (!cursor || isMore || all.length >= (shown?.records.length ?? 0))
          return { did, records: all, next: cursor };
      }
    }
    async function again(isMore: boolean) {
      // What changed since the request went out is read after it.
      if (isBusy) return void (isLate = true);
      isBusy = true;
      setReading(true);
      setFailed(false);
      const answer = await readAll(isMore);
      isBusy = false;
      if (!isHere) return;
      setReading(false);
      if (!answer) return setFailed(true);
      shown = answer;
      setRead(answer);
      stops.forEach((stop) => stop());
      stops = answer.records.map(({ id }) => records.watch(id, check));
      known = signs();
      if (!isLate) return;
      isLate = false;
      void again(false);
    }
    go.current = again;
    const ends = [records.watchRun(check), records.watchActs(check)];
    void again(false);
    return () => {
      isHere = false;
      [...ends, ...stops].forEach((stop) => stop());
    };
  }, [records, run]);
  return {
    read,
    failed,
    isReading,
    more: useCallback(() => void go.current(true), []),
    retry: useCallback(() => void go.current(false), []),
  };
}
