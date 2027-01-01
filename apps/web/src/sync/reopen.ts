import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";

import { privateRequest } from "@/lib/api";
import type { Place } from "@/lib/place";
import { MOST_POINTS, relied, resumed } from "./edits";
import type { Keeper, Kept, lookUp } from "./kept";
import { advance, type Snapshot } from "./live";
import { noWork, workKey, type Work } from "./work";

type Context = components["schemas"]["WorkspaceContext"];

/** What this device has to do with one open workspace. */
export type Reopened = {
  /**
   * What the page starts with: what was kept, with the changes since. The instance
   * confirmed it for this page.
   */
  first?: Snapshot | undefined;
  /** The places saved here before the instance was asked about that. */
  places?: Place[] | undefined;
  /** Only once the instance confirmed the access of whoever is here. */
  keeper?: Keeper | undefined;
};

/** The value, or nothing if it takes longer than the page can wait. */
const within = <T>(ms: number, value: Promise<T>): Promise<T | undefined> =>
  Promise.race([value, new Promise<undefined>((resolve) => setTimeout(resolve, ms, undefined))]);

/**
 * Ask about what this device kept while the page does something else. When that is done,
 * it gets what was found and asked by then. A device that takes much longer has nothing
 * for this page. One that is already open needs no more than the keeper.
 */
export function askAhead<T>(
  looking: ReturnType<typeof lookUp> | undefined,
  opening: boolean,
  ask: (kept: Kept) => T,
) {
  let asked: T | undefined;
  let late = false;
  void looking?.then((found) => {
    if (opening && found?.kept && !late) asked = ask(found.kept);
  });
  return async () => {
    const found = looking && (await within(200, looking));
    late = true;
    return { keeper: found?.keeper, kept: opening ? found?.kept : undefined, asked };
  };
}

/**
 * Ask for the changes to what this device kept. The answer comes from one moment in
 * which the instance checked the session, the membership and the history, so it is also
 * the permission to show the rest. Nothing kept is shown without it.
 */
async function catchUp(
  {
    client,
    cache,
    signal,
  }: { client: SnowblocksApiClient; cache: QueryClient; signal: AbortSignal },
  context: Context,
  kept: Kept,
) {
  const { position, mark, blocks, layout, workspace, role } = kept;
  // This page may have been here before and know more than what is kept.
  const known = cache.getQueryData<Work>(workKey(context)) ?? noWork;
  const seen = [...relied(known, MOST_POINTS - 1), { position, mark }];
  const { workspace_id } = context;
  const { data, error } = await client.POST("/api/workspaces/{workspace_id}/blocks/changes", {
    ...privateRequest,
    signal,
    params: { path: { workspace_id } },
    body: { workspace: context, after: position, seen, wait: false, role },
  });
  if (error?.error === "history_unavailable") return "outdated";
  // Whatever it is, the page asks for more than this and learns of it there.
  if (!data) return undefined;
  // Something in between repeated an older answer. It says nothing of now, and permits nothing.
  if (data.after !== position) return undefined;
  // Another role may see other things.
  if (data.role !== role) return "outdated";
  const first = advance({ position, mark, blocks, layout, workspace, restored: false }, data);
  if (!first) return "outdated";
  return {
    first,
    /** Call when it is going to be shown, and not for an answer that came too late. */
    accept: () =>
      cache.setQueryData<Work>(workKey(context), (work = noWork) => resumed(work, seen, data)),
  };
}

/** The same, for as long as a page can wait for it. Without an answer it reads a new list. */
export function resume(...about: Parameters<typeof catchUp>) {
  const answer = catchUp(...about).catch(() => undefined);
  return () => within(1000, answer);
}

/**
 * The whole list, for a workspace that this page was not in before. Otherwise the page reads
 * it itself, because what it did there relies on more than a list.
 */
export async function readFirst(
  {
    client,
    cache,
    signal,
  }: { client: SnowblocksApiClient; cache: QueryClient; signal: AbortSignal },
  context: Context,
): Promise<Snapshot | undefined> {
  if (cache.getQueryData(workKey(context))) return undefined;
  const { workspace_id } = context;
  const answer = client.POST("/api/workspaces/{workspace_id}/blocks", {
    ...privateRequest,
    signal,
    params: { path: { workspace_id } },
    body: { workspace: context, seen: [] },
  });
  const data = (
    await within(
      1000,
      answer.catch(() => undefined),
    )
  )?.data;
  // Whatever is wrong, the page asks again and learns of it there.
  if (!data || signal.aborted) return undefined;
  // The page goes on from here, and says so in what it asks.
  cache.setQueryData<Work>(workKey(context), resumed(noWork, [], { ...data, changes: [] }));
  // Who is here is no part of what this device keeps.
  const { people: _, ...first } = data;
  return first;
}

/** Until what a page opened with is kept, and then between two writes. */
const SOON = 1000;
const RARELY = 10000;

/**
 * Keep the confirmed list on this device, now and then. Writing late loses nothing: an
 * older list is as whole as a newer one, and the instance has the changes since.
 */
export function useKeeping(
  device: RefObject<Reopened>,
  snapshot: Snapshot | undefined,
  { membership_id, role }: Pick<Kept, "membership_id" | "role">,
) {
  // The list was read with this one. After a change it may hold what a later role cannot
  // see, and the next opening reads a new list.
  const [readAs] = useState(role);
  const unkept = useRef<Snapshot>(undefined);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const write = useEffectEvent(() => {
    timer.current = undefined;
    if (!unkept.current || !device.current.keeper) return;
    const { restored: _, ...list } = unkept.current;
    unkept.current = undefined;
    device.current.keeper.keep({ membership_id, role: readAs, ...list });
  });
  const wait = useRef(SOON);
  useEffect(() => {
    unkept.current = snapshot;
    if (!snapshot || timer.current) return;
    timer.current = setTimeout(() => write(), wait.current);
    wait.current = RARELY;
  }, [snapshot]);
  useEffect(() => {
    const leaving = () => {
      if (document.hidden) write();
    };
    const left = () => write();
    document.addEventListener("visibilitychange", leaving);
    window.addEventListener("pagehide", left);
    return () => {
      document.removeEventListener("visibilitychange", leaving);
      window.removeEventListener("pagehide", left);
      clearTimeout(timer.current);
      write();
    };
  }, [device]);
}
