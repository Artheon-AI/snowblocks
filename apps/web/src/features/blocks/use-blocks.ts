import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import {
  notifyManager,
  skipToken,
  useQuery,
  useQueryClient,
  type QueryKey,
} from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react";

import { peopleChanged } from "@/features/team/queries";
import { privateRequest } from "@/lib/api";
import { knownRefusal } from "@/lib/refusal";
import { useAfterUpdate } from "@/lib/updating";
import { useWhileShown } from "@/lib/while-shown";
import { relied, saved, savedLayout, savedName, shown } from "@/sync/edits";
import { blocksIn, shownLayout } from "@/sync/layout";
import { newest, Struggling, useLive, type Point, type Snapshot } from "@/sync/live";
import type { Kind } from "@/sync/records/types";
import { useRecordsOf } from "@/sync/records/use-records";
import { useKeeping, type Reopened } from "@/sync/reopen";
import { WORKSPACE, type Change, type Problem } from "@/sync/types";
import { noWork, workKey, type Work } from "@/sync/work";
import { workQueue } from "@/sync/work-queue";

type Reply = { data?: Change; error?: { error?: Problem }; response: Response };

export function useBlocks({
  client,
  actor,
  workspace,
  device,
  kinds,
  settings,
  ...access
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspace: components["schemas"]["Workspace"];
  /** What this device kept of the workspace, and may keep. */
  device: RefObject<Reopened>;
  /** The kinds of records that the blocks of this page have. */
  kinds: Kind[];
  /** Where the settings of those blocks are kept, to read them again when one changed. */
  settings: QueryKey[];
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
  /** This membership ended. */
  denied: () => void;
  /** The instance answered this membership, also after it could not be reached. */
  reached: () => void;
}) {
  // An answer can arrive after this page is gone. It then says nothing about the
  // account or the membership that is on screen now.
  const whileShown = useWhileShown();
  const signedOut = () => whileShown(access.signedOut);
  const recheck = () => whileShown(access.recheck);
  const denied = () => whileShown(access.denied);
  /** The instance was updated, and tells this page nothing more until it is loaded again. */
  const [outdated, setOutdated] = useState(false);
  const tooOld = () => whileShown(() => setOutdated(true));
  const reached = () =>
    whileShown(() => {
      setOutdated(false);
      access.reached();
    });
  const { workspace_id, membership_id, role } = workspace;
  const context = { actor, workspace_id, membership_id };
  const cache = useQueryClient();
  const queryKey = ["blocks", context];
  const ownKey = workKey(context);
  const { data: work = noWork } = useQuery<Work>({
    queryKey: ownKey,
    queryFn: skipToken,
    initialData: noWork,
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  });
  /** Who is here, as this page last heard, see `BlockChanges.people`. */
  const people = useRef<string>(undefined);
  /** Read the lists of people and the settings again when one of them changed. */
  function heardOf(now: string) {
    if (people.current === now) return;
    people.current = now;
    recheck();
    peopleChanged(cache, settings);
    // It says no more than that something is different, and a rate may be.
    cache.getQueryData<Work>(ownKey)?.records?.otherRates();
  }
  const list = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // `useLive` asks what changed when someone returns.
    refetchOnWindowFocus: false,
    // The instance has just confirmed what it starts with, if it starts with anything.
    initialData: () => device.current.first,
    refetchOnMount: false,
    structuralSharing: newest,
    queryFn: async ({ signal }): Promise<Snapshot> => {
      const { seen, answered } = queue.asking();
      const { response, data, error } = await client.POST("/api/workspaces/{workspace_id}/blocks", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: { workspace: context, seen },
      });
      if (signal.aborted) throw signal.reason;
      if (response.status === 401) signedOut();
      // Every role may read the list. Only the instance gives a reason.
      if (error?.error === "forbidden") denied();
      if (error?.error === "client_too_old") tooOld();
      if (!data) throw new Struggling();
      reached();
      const { people: here, ...read } = data;
      people.current ??= here;
      // Nobody sees one of them without the other.
      notifyManager.batch(() => {
        if (data.restored) cache.setQueryData<Snapshot>(queryKey, read);
        answered(data);
      });
      if (data.restored) {
        // No window may keep what is gone.
        device.current.keeper?.renew();
        // So are names, roles and members. They are read elsewhere.
        recheck();
        peopleChanged(cache, settings);
      }
      return { ...read, restored: false };
    },
  });
  const {
    behind,
    retry: retryNow,
    hurry,
  } = useLive({
    queryKey,
    read: async () => {
      const { isError, error } = await list.refetch({ cancelRefetch: false });
      if (isError) throw error;
    },
    ask: async (after, wait, leaving) => {
      const before = queue.history();
      const { seen, answered } = queue.asking();
      const records = cache.getQueryData<Work>(ownKey)?.records;
      const point = records?.point();
      const { response, data, error } = await client.POST(
        "/api/workspaces/{workspace_id}/blocks/changes",
        {
          ...privateRequest,
          signal: leaving,
          params: { path: { workspace_id } },
          body: {
            ...{ workspace: context, after, seen, wait, role, people: people.current ?? null },
            ...(point && { records: point }),
          },
        },
      );
      if (leaving.aborted) throw leaving.reason;
      if (response.status === 401) signedOut();
      if (error?.error === "forbidden") denied();
      if (error?.error === "client_too_old") tooOld();
      // Records have a history of their own, so this counts whatever became of the blocks.
      const news = data?.records ?? undefined;
      if (data) records?.hear(point, news);
      // It is about a history that this page has left since.
      if (queue.history() !== before) return "again";
      if (error?.error === "history_unavailable") return "refused";
      if (!data) throw new Struggling();
      reached();
      if (data.role !== role) recheck();
      heardOf(data.people);
      const applied = () => {
        answered(data);
        data.changes.forEach(queue.applied);
      };
      const changed = news?.many.length ? "many" : news?.changed.length ? "changed" : undefined;
      return { ...data, applied, records: changed };
    },
  });
  useRecordsOf(client, context, kinds, work.records, hurry);
  /** Send one change. The feed brings what it did, so nothing is read again for it. */
  async function send(request: () => Promise<Reply>): Promise<Change | Problem> {
    try {
      const answer = await request();
      const { data, error, response } = answer;
      if (data) {
        // The instance can be reached again, if it could not before.
        reached();
        retryNow();
        return data;
      }
      if (response.status === 401) signedOut();
      if (error?.error === "forbidden") recheck();
      const refused = knownRefusal(answer);
      if (refused) return refused;
    } catch {
      // Nobody answered.
    }
    // The feed may already have the answer.
    retryNow();
    return "unknown";
  }
  const options = () => ({
    ...privateRequest,
    signal: AbortSignal.timeout(15000),
    params: { path: { workspace_id } },
  });
  /** Nobody can decide about a refusal without what is saved now. Later changes bring the rest. */
  async function reread() {
    await cache.refetchQueries({ queryKey, exact: true });
    // Another read took its place, and is as good because it began later.
    while (cache.isFetching({ queryKey, exact: true }))
      await cache.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
  }
  const queue = workQueue({
    work: () => cache.getQueryData<Work>(ownKey),
    // Late answers change nothing once this work was dropped with the access to it.
    update: (change) => cache.setQueryData<Work>(ownKey, (known) => known && change(known)),
    snapshot: () => cache.getQueryData<Snapshot>(queryKey),
    send: ({ id, block_id, version, seen, set }) =>
      send(() => {
        const asked = { workspace: context, operation_id: id, seen, version };
        return block_id === WORKSPACE
          ? client.POST("/api/workspaces/{workspace_id}/rename", {
              ...options(),
              body: { ...asked, name: set.name! },
            })
          : client.POST("/api/workspaces/{workspace_id}/blocks/edit", {
              ...options(),
              body: { ...asked, block_id, set },
            });
      }),
    arrange: ({ id, version, seen, layout }) =>
      send(() =>
        client.POST("/api/workspaces/{workspace_id}/layout", {
          ...options(),
          body: { workspace: context, operation_id: id, seen, version, layout: layout! },
        }),
      ),
    reread,
  });
  // What was sent while it was updated was not looked at.
  useAfterUpdate(client, () => {
    queue.askAgain();
    work.records?.askAgain();
  });
  const { data } = list;
  const now = useMemo(() => data && saved(data, work), [data, work]);
  const blocks = useMemo(() => now && shown(now, work.edits), [now, work.edits]);
  const name = useMemo(() => {
    const saved = data && savedName(data, work);
    return saved && { saved, shown: shown([saved], work.edits)[0]! };
  }, [data, work]);
  // Fitted to the very blocks beside it, so that no view ever has one without the other.
  const rail = useMemo(
    () => data && now && shownLayout(savedLayout(data, work), work.rail, now),
    [data, now, work],
  );
  useKeeping(device, data, { membership_id, role });
  const { look } = queue;
  const onList = useEffectEvent(look);
  useLayoutEffect(() => {
    if (data) onList();
  }, [data]);

  type Asking = { operation_id: string; seen: Point[] };
  async function simple<Body extends Asking>(
    body: Body,
    request: (body: Body) => Promise<Reply>,
    block_id?: string,
    was?: "shared",
  ) {
    const outcome = await queue.ask(
      body.operation_id,
      body.seen,
      (seen) => send(() => request({ ...body, seen })),
      was,
    );
    if (outcome === "block_unavailable" && block_id) queue.gone(block_id);
    if (outcome === "block_changed" || outcome === "restored") await reread();
    return outcome;
  }
  /**
   * Save where a block of theirs is on their rail, unless their layout says it already. Once
   * everyone has it, one that no layout names stands at the end, here as well. Says whether to
   * go on.
   */
  async function keepPlace(id: string) {
    const acts = () => cache.getQueryData<Work>(ownKey)?.rail.acts ?? [];
    function isKept() {
      const [data, work] = [
        cache.getQueryData<Snapshot>(queryKey),
        cache.getQueryData<Work>(ownKey),
      ];
      if (!data || !work) return false;
      // Nothing to keep of one that is gone. The instance says so.
      const isGone = !saved(data, work).some((b) => b.block_id === id);
      return isGone || blocksIn(savedLayout(data, work).entries).includes(id);
    }
    if (isKept()) return true;
    const act = queue.layouts.act({ keep: id });
    await new Promise<void>((done) => {
      const isOpen = () =>
        acts().some((a) => a.id === act) && acts().every((a) => a.state !== "unknown");
      function look() {
        if (isOpen()) return;
        end();
        clearTimeout(late);
        done();
      }
      const end = cache.getQueryCache().subscribe(look);
      const late = setTimeout(() => (end(), done()), 15000);
      look();
    });
    // Trying again asks for it anew. If it was saved after all, that does no harm.
    queue.layouts.discard(act);
    return isKept();
  }
  const seen = useMemo(() => relied(work), [work]);
  // A page without a list keeps saying so while it tries again.
  const failed = data ? behind : list.errorUpdateCount > 0;
  return {
    context,
    /** The records of this workspace that the page has. */
    records: work.records,
    /** What the blocks here rely on. A change made from them says so. */
    seen,
    /** The instance went back to an earlier state, and the person was not told yet. */
    restored: work.restored,
    /** What they had finished here that this undid. */
    undone: work.undone,
    noted: queue.noted,
    /** The blocks as every view shows them, with this person's unfinished edits. */
    blocks,
    /** The same blocks as they are known to be saved. */
    saved: now,
    /**
     * The name of the workspace, as it is saved and as every view shows it. The list has a
     * place in the history, so where there is one it says this and not `workspace`.
     */
    name,
    /**
     * How this person arranged them, with what they did last. Every block is there once, on
     * the rail or off it.
     */
    rail,
    /** What they did to it that is not known to be saved, oldest first. */
    arranging: work.rail.acts,
    /** Arrange their own rail, try that again, or give it up. */
    arrange: queue.layouts,
    /** Edits that are not known to be saved, oldest first. */
    edits: work.edits,
    /** Whether there is no such block. A list that could not be read again may lack a new one. */
    gone: (id: string) =>
      work.confirmed[id] === null ||
      (!!blocks && !failed && !blocks.some((b) => b.block_id === id)),
    /** Whether someone removed it, which is certain and for good. */
    removed: (id: string) => work.confirmed[id] === null,
    failed,
    outdated,
    checking: list.isFetching,
    /** Try again now. */
    refresh: retryNow,
    add: (asked: components["schemas"]["AddBlock"]) =>
      simple(asked, (body) =>
        client.POST("/api/workspaces/{workspace_id}/blocks/add", { ...options(), body }),
      ),
    /**
     * Change some fields of a block or the name of the workspace, on every screen at once. The edit stays in
     * `edits` until it is saved or given up.
     */
    edit: queue.edit,
    /** Repeat an edit whose outcome is unknown. It is saved once at most. */
    retry: queue.retry,
    /** Give up an edit that was refused, or stop asking about one. */
    discard: queue.discard,
    /** Give everyone a block of one's own. It stays where it is on this person's rail. */
    share: async (asked: components["schemas"]["ShareBlock"]) => {
      const { block_id } = asked;
      if (!(await keepPlace(block_id))) return "unknown" as const;
      return simple(
        asked,
        (body) =>
          client.POST("/api/workspaces/{workspace_id}/blocks/share", { ...options(), body }),
        block_id,
        "shared",
      );
    },
    remove: async (asked: components["schemas"]["RemoveBlock"]) => {
      const { block_id } = asked;
      const outcome = await simple(
        asked,
        (body) =>
          client.POST("/api/workspaces/{workspace_id}/blocks/remove", { ...options(), body }),
        block_id,
      );
      if (typeof outcome !== "string") queue.removed(block_id);
      return outcome;
    },
  };
}
export type WorkspaceBlocks = ReturnType<typeof useBlocks>;
