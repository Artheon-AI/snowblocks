import type { components } from "@snowblocks/api-client";
import { replaceEqualDeep, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";

export type Snapshot = components["schemas"]["Blocks"] & {
  /** Where this page was when it asked for this complete list. */
  asked?: number | undefined;
};
type Batch = components["schemas"]["BlockChanges"];

/**
 * The snapshot with the changes after it, or nothing when some may be missing in
 * between. A batch covers a range, so one that overlaps what is known repeats old
 * news, and a position without a change belongs to something this person may not see.
 */
export function advance(known: Snapshot, batch: Batch): Snapshot | undefined {
  if (batch.after > known.position) return undefined;
  let { blocks } = known;
  let at = batch.after;
  for (const change of batch.changes) {
    if (change.position <= at || change.position > batch.position) return undefined;
    at = change.position;
    if (at <= known.position) continue;
    if ("removed" in change) blocks = blocks.filter((b) => b.block_id !== change.removed);
    else {
      const { block } = change;
      const found = blocks.findIndex((b) => b.block_id === block.block_id);
      blocks = found < 0 ? [...blocks, block] : blocks.with(found, block);
    }
  }
  return batch.position > known.position ? { position: batch.position, blocks } : known;
}

/**
 * What to keep when a snapshot arrives. Changes may have carried this page past a
 * list that was on its way. Otherwise the list says what is saved now, also when
 * its position is lower, as after a restored backup.
 */
export function newest(known: unknown, arrived: unknown): unknown {
  const [old, next] = [known as Snapshot | undefined, arrived as Snapshot];
  if (old && old.position > next.position && old.position !== next.asked) return old;
  return replaceEqualDeep(known, arrived);
}

const watchVisibility = (changed: () => void) => {
  window.addEventListener("visibilitychange", changed);
  return () => window.removeEventListener("visibilitychange", changed);
};

/**
 * Over HTTP/1.1 a browser opens six connections to one address for all its windows
 * together. A waiting request keeps one, so only three windows wait at a time and
 * leave the rest for everything else. Any others ask without waiting.
 */
async function inTurn<T>(ask: (wait: boolean) => Promise<T>): Promise<T> {
  // Only a page without HTTPS lacks locks, such as one inside the desktop app.
  if (!("locks" in navigator)) return ask(true);
  for (const place of [1, 2, 3]) {
    const held = await navigator.locks.request(
      `snowblocks:live:${String(place)}`,
      { ifAvailable: true },
      async (lock) => lock && { reply: await ask(true) },
    );
    if (held) return held.reply;
  }
  return ask(false);
}

/** Between two questions when the answer comes at once and holds nothing new. */
const PAUSE = 1000;
/** Doubles with every failure. Spread out, so that people do not all return at once. */
const retryAfter = (failures: number) =>
  Math.min(30000, 1000 * 2 ** (failures - 1)) * (0.75 + Math.random() / 2);

/**
 * Keep the snapshot under `queryKey` up to date for as long as someone can see the
 * page. Changes are applied only when they continue it. After anything else, such
 * as an interruption, a gap or a position the instance refuses, the page reads one
 * complete list and goes on from there.
 */
export function useLive({
  queryKey,
  read,
  ask,
  removed,
}: {
  queryKey: readonly unknown[];
  /** Read the complete list, or join a read on its way. Says whether it arrived. */
  read: () => Promise<boolean>;
  /** The changes after a position. "refused" if the instance cannot continue from it. */
  ask: (after: number, wait: boolean, signal: AbortSignal) => Promise<Batch | "refused">;
  /** Someone removed this block, which is for good. */
  removed: (id: string) => void;
}) {
  const cache = useQueryClient();
  const visible = useSyncExternalStore(watchVisibility, () => !document.hidden);
  const retry = useRef<() => void>(undefined);
  const onRead = useEffectEvent(read);
  const onAsk = useEffectEvent(ask);
  const onRemoved = useEffectEvent(removed);
  const scope = JSON.stringify(queryKey);

  useEffect(() => {
    if (!visible) return;
    const key = JSON.parse(scope) as unknown[];
    const leaving = new AbortController();
    const { signal } = leaving;
    const pause = (ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        retry.current = () => (clearTimeout(timer), resolve());
      });
    const online = () => retry.current?.();
    window.addEventListener("online", online);

    async function follow() {
      let failures = 0;
      let uncertain = false;
      while (!signal.aborted) {
        const state = cache.getQueryState<Snapshot>(key);
        if (uncertain || !state?.data || state.status === "error") {
          uncertain = !(await onRead());
          if (uncertain && !signal.aborted) await pause(retryAfter(++failures));
          continue;
        }
        const { position } = state.data;
        const started = performance.now();
        const reply = await inTurn((wait) => onAsk(position, wait, signal)).catch(() => undefined);
        // This page has moved on, and the answer belongs to where it was.
        if (signal.aborted) return;
        const known = cache.getQueryData<Snapshot>(key);
        const next = known && typeof reply === "object" && advance(known, reply);
        if (next && typeof reply === "object") {
          cache.setQueryData(key, next);
          for (const change of reply.changes) if ("removed" in change) onRemoved(change.removed);
          failures = 0;
          const left = PAUSE - (performance.now() - started);
          if (!reply.changes.length && left > 0) await pause(left);
          continue;
        }
        uncertain = true;
        failures++;
        // A gap needs a new list straight away, unless that did not help before.
        if (!reply || failures > 1) await pause(retryAfter(failures));
      }
    }
    void follow();
    return () => {
      window.removeEventListener("online", online);
      leaving.abort();
      retry.current?.();
    };
  }, [cache, scope, visible]);

  /** Stop waiting for the next attempt. */
  return () => retry.current?.();
}
