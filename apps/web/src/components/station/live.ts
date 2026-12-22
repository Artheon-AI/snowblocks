import type { components } from "@snowblocks/api-client";
import { replaceEqualDeep, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";

/** Everything at one position. Its mark tells this history from any other, see `Point`. */
export type Snapshot = components["schemas"]["Blocks"];
/** A position in one history, see `016_histories.sql`. Another history has another mark there. */
export type Point = components["schemas"]["Point"];
type Batch = components["schemas"]["BlockChanges"];
/** Changes, and what to do once they are in the snapshot. No one can see it before that. */
type Heard = Batch & { applied: () => void };

/**
 * The snapshot with the changes after it, or nothing when some may be missing in
 * between. A batch covers a range, so one that overlaps what is known repeats old
 * news, and a position without a change belongs to something this person may not see.
 */
export function advance(known: Snapshot, batch: Batch): Snapshot | undefined {
  if (batch.after > known.position) return undefined;
  let { blocks, layout } = known;
  let at = batch.after;
  for (const change of batch.changes) {
    if (change.position <= at || change.position > batch.position) return undefined;
    at = change.position;
    if (at <= known.position) continue;
    // It is always the newest one, whichever change tells of it.
    if ("layout" in change) layout = change.layout ?? layout;
    else if ("removed" in change) blocks = blocks.filter((b) => b.block_id !== change.removed);
    else {
      const { block } = change;
      const found = blocks.findIndex((b) => b.block_id === block.block_id);
      blocks = found < 0 ? [...blocks, block] : blocks.with(found, block);
    }
  }
  const { position, mark } = batch;
  return position > known.position ? { ...known, position, mark, blocks, layout } : known;
}

/**
 * What to keep when a snapshot arrives. Changes may have carried this page past a
 * list that was on its way. Otherwise the list says what is saved now. One from another
 * history always does, because positions there say nothing about those here.
 */
export function newest(known: unknown, arrived: unknown): unknown {
  const [old, next] = [known as Snapshot | undefined, arrived as Snapshot];
  if (old && old.position > next.position && !next.restored) return old;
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
/** The instance, or something in front of it, answered without what was asked for. */
export class Struggling extends Error {}
/**
 * Doubles with every failure, up to 30 seconds for an instance that cannot keep up.
 * When nobody answers there is nothing to spare, so the page is back soon after the
 * connection. Spread out, so that people do not all return at once.
 */
const retryAfter = (failures: number, error: unknown) =>
  Math.min(error instanceof Struggling ? 30000 : 1500, 1000 * 2 ** (failures - 1)) *
  (0.75 + Math.random() / 2);

/**
 * Keep the snapshot under `queryKey` up to date for as long as someone can see the
 * page. Changes are applied only when they continue it. After an interruption the page
 * goes on from the last change it applied. When that does not work either, or after a
 * gap or a position the instance refuses, it reads one complete list and starts there.
 */
export function useLive({
  queryKey,
  read,
  ask,
}: {
  queryKey: readonly unknown[];
  /** Read the complete list, or join a read on its way. */
  read: () => Promise<void>;
  /**
   * The changes after a position. "refused" if the instance cannot continue from it,
   * and "again" if this page has moved to another history since it asked.
   */
  ask: (after: number, wait: boolean, signal: AbortSignal) => Promise<Heard | "refused" | "again">;
}) {
  const cache = useQueryClient();
  const visible = useSyncExternalStore(watchVisibility, () => !document.hidden);
  const retry = useRef<() => void>(undefined);
  const onRead = useEffectEvent(read);
  const onAsk = useEffectEvent(ask);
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
      // In a row, and apart. A list that arrives does not mean that changes do.
      let unread = 0;
      let unheard = 0;
      let uncertain = false;
      while (!signal.aborted) {
        const state = cache.getQueryState<Snapshot>(key);
        if (uncertain || !state?.data || state.status === "error") {
          try {
            await onRead();
            uncertain = false;
            unread = 0;
          } catch (error) {
            uncertain = true;
            if (!signal.aborted) await pause(retryAfter(++unread, error));
          }
          continue;
        }
        const { position } = state.data;
        const started = performance.now();
        // After an interruption, do not wait to learn that the connection is back.
        const reply = await inTurn((wait) => onAsk(position, wait && !unheard, signal)).catch(
          (error: unknown) => ({ error }),
        );
        // This page has moved on, and the answer belongs to where it was.
        if (signal.aborted) return;
        if (reply === "again") continue;
        const known = cache.getQueryData<Snapshot>(key);
        const heard = reply !== "refused" && !("error" in reply) ? reply : undefined;
        const next = known && heard && advance(known, heard);
        if (next) {
          cache.setQueryData(key, next);
          heard.applied();
          unheard = 0;
          const left = PAUSE - (performance.now() - started);
          if (!heard.changes.length && left > 0) await pause(left);
          continue;
        }
        unheard++;
        const failed = reply !== "refused" && "error" in reply;
        // Nobody answered, so this page may have missed nothing it cannot still be told.
        const again = failed && unheard === 1 && !(reply.error instanceof Struggling);
        uncertain = !again;
        // A gap needs a new list straight away, unless that did not help before. So does a
        // second silence, because that list says whether the page is out of date.
        if (failed ? again || unheard > 2 || reply.error instanceof Struggling : unheard > 1)
          await pause(retryAfter(unheard, failed ? reply.error : new Struggling()));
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
