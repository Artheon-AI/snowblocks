import type { components } from "@snowblocks/api-client";
import { replaceEqualDeep, useQueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";

import { isShared } from "./types";

/** Everything at one position. Its mark tells this history from any other, see `Point`. */
export type Snapshot = Omit<components["schemas"]["Blocks"], "people">;
/** A position in one history, see `003_blocks.sql`. Another history has another mark there. */
export type Point = components["schemas"]["Point"];
type Batch = Omit<components["schemas"]["BlockChanges"], "people" | "records">;
/** Changes, and what to do once they are in the snapshot. No one can see it before that. */
type Heard = Batch & {
  applied: () => void;
  /** Whether records changed too, and if so many that a page must not ask again at once. */
  records?: "changed" | "many" | undefined;
};

/**
 * The snapshot with the changes after it, or nothing when some may be missing in
 * between. A batch covers a range, so one that overlaps what is known repeats old
 * news, and a position without a change belongs to something this person may not see.
 */
export function advance(known: Snapshot, batch: Batch): Snapshot | undefined {
  if (batch.after > known.position) return undefined;
  let { blocks, layout, workspace } = known;
  let at = batch.after;
  for (const change of batch.changes) {
    if (change.position <= at || change.position > batch.position) return undefined;
    at = change.position;
    if (at <= known.position) continue;
    // It is always the newest one, whichever change tells of it.
    if ("layout" in change) layout = change.layout ?? layout;
    else if ("workspace" in change) workspace = change.workspace;
    else if ("removed" in change) blocks = blocks.filter((b) => b.block_id !== change.removed);
    else {
      const { block } = change;
      // From when it was this member's own. It has its place among everyone's blocks from the
      // later change that gave it to them.
      if (!block.personal && block.version > at) continue;
      const found = blocks.findIndex((b) => b.block_id === block.block_id);
      blocks =
        found < 0
          ? [...blocks, block]
          : isShared(blocks[found]!, block)
            ? [...blocks.toSpliced(found, 1), block]
            : blocks.with(found, block);
    }
  }
  const { position, mark } = batch;
  return position > known.position
    ? { ...known, position, mark, blocks, layout, workspace }
    : known;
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
/** The instance answers a waiting request within 8 seconds. After sleep it never may. */
const LONGEST = { waiting: 14000, now: 5000 };
/** The instance, or something in front of it, answered without what was asked for. */
export class Struggling extends Error {}
/**
 * Doubles with every failure, up to 10 seconds for an instance that cannot keep up.
 * When nobody answers there is nothing to spare, so the page is back soon after the
 * connection. Spread out, so that people do not all return at once.
 */
const retryAfter = (failures: number, error: unknown) =>
  Math.min(error instanceof Struggling ? 10000 : 1500, 1000 * 2 ** (failures - 1)) *
  (0.75 + Math.random() / 2);

/**
 * Keep the snapshot under `queryKey` up to date for as long as someone can see the page.
 *
 * This is the one place for what a page does when it comes back, after an outage, after
 * it was hidden or when someone looks at it again. It asks for the changes after the last
 * one it applied, however long that was ago, because a silence is no gap: whatever
 * happened meanwhile, the instance knows whether it can go on from there. Only when it
 * cannot does the page read a complete list and start with that. The same answer says
 * whether this person still has access, and in which role.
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
  /** More than one question in a row went unanswered, so what is on screen may be old. */
  const [behind, setBehind] = useState(false);
  const retry = useRef<() => void>(undefined);
  /** Ends a request that waits for news, to ask at once whether there are any. */
  const hurry = useRef<() => void>(undefined);
  /** Whether this page did not follow for a while, and may have missed something. */
  const away = useRef(false);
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
    function back() {
      retry.current?.();
      hurry.current?.();
    }
    for (const event of ["online", "focus"]) window.addEventListener(event, back, { signal });

    async function follow() {
      let failures = 0;
      /** The instance cannot go on from what is here, or something is missing in between. */
      let lost = false;
      /** How many lists in a row did not help with that. */
      let useless = 0;
      // Do not wait for news to learn that the connection is back.
      let now = away.current;
      function failed(error: unknown) {
        if (++failures > 1) setBehind(true);
        return pause(retryAfter(failures, error));
      }
      while (!signal.aborted) {
        const known = cache.getQueryData<Snapshot>(key);
        if (!known || lost) {
          try {
            await onRead();
            lost = false;
            failures = 0;
            setBehind(false);
          } catch (error) {
            if (signal.aborted) return;
            // This page knows already that it is out of date.
            if (lost) setBehind(true);
            await failed(error);
          }
          continue;
        }
        const started = performance.now();
        const attempt = new AbortController();
        const reply = await inTurn((wait) => {
          const waits = wait && !now;
          hurry.current = waits ? () => attempt.abort() : undefined;
          const limit = AbortSignal.timeout(waits ? LONGEST.waiting : LONGEST.now);
          return onAsk(known.position, waits, AbortSignal.any([signal, attempt.signal, limit]));
        }).catch((error: unknown) => ({ error }));
        hurry.current = undefined;
        // This page has moved on, and the answer belongs to where it was.
        if (signal.aborted) return;
        if (attempt.signal.aborted) {
          now = true;
          continue;
        }
        if (reply === "again") continue;
        if (reply !== "refused" && "error" in reply) {
          now = true;
          await failed(reply.error);
          continue;
        }
        failures = 0;
        const latest = cache.getQueryData<Snapshot>(key);
        const next = reply !== "refused" && latest && advance(latest, reply);
        if (!next) {
          lost = true;
          if (useless++) await pause(retryAfter(useless - 1, new Struggling()));
          continue;
        }
        cache.setQueryData(key, next);
        reply.applied();
        setBehind(false);
        away.current = false;
        useless = 0;
        const left = PAUSE - (performance.now() - started);
        if (reply.records === "many") await pause(PAUSE);
        else if (!reply.changes.length && !reply.records && left > 0 && !now) await pause(left);
        now = false;
      }
    }
    void follow();
    return () => {
      away.current = true;
      leaving.abort();
      retry.current?.();
    };
  }, [cache, scope, visible]);

  return {
    behind,
    /** Stop waiting for the next attempt. */
    retry: () => retry.current?.(),
    /** Ask at once, also when a request waits for news. */
    hurry: () => {
      retry.current?.();
      hurry.current?.();
    },
  };
}
