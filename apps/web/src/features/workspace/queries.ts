import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";

import { forgetPictures } from "@/components/picture";
import { forgetPlaces, savedPlaces } from "@/features/tabs/storage";
import { privateRequest } from "@/lib/api";
import { latestIn } from "@/lib/query-cache";
import { forget, lookUp } from "@/sync/kept";
import { askAhead, readFirst, resume as resumeList, type Reopened } from "@/sync/reopen";
import { stripLeft, type Rules } from "@/sync/records/writings";
import { forgetWork } from "@/sync/work";

type Workspace = components["schemas"]["Workspace"];
/** The workspaces of an account, and the one that this page is about. */
export type Access = components["schemas"]["Directory"] & {
  current?: Workspace;
  /** "ended" once this page has shown the workspace, otherwise "unavailable". */
  denied?: "ended" | "unavailable";
};

const accesses = ["workspaces"];
export const latestAccess = (cache: QueryClient) => latestIn<Access>(cache, accesses);

/** Read them again, because something in them changed. */
export const accessChanged = (cache: QueryClient) =>
  cache.invalidateQueries({ queryKey: accesses });

/** The workspaces of this account, and its access to the one on screen, checked now and then. */
export function useAccess({
  client,
  actor,
  workspaceId,
  signedOut,
  rules,
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspaceId: string | undefined;
  /** The session ended. */
  signedOut: () => void;
  /** How the long texts of this person are put together. */
  rules: Rules;
}) {
  const opened = useRef<string>(undefined);
  const cache = useQueryClient();
  /** This device's copy of the workspace, looked up once for each time it is opened. */
  const lookingUp = useRef<ReturnType<typeof lookUp>>(undefined);
  const device = useRef<Reopened>({});
  const { instance_id, account_id } = actor;
  /** IDs are only unique within one instance, and a browser can know several. */
  const isOwn = (at: typeof actor) =>
    at.instance_id === instance_id && at.account_id === account_id;
  function forgetWorkspace() {
    lookingUp.current = undefined;
    device.current = {};
    void forget((at) => isOwn(at) && at.workspace_id === workspaceId);
  }
  /** The session ended, as the instance says. */
  function refresh() {
    device.current = {};
    void forget(isOwn);
    forgetPictures(cache);
    signedOut();
  }
  const queryKey = [...accesses, actor, workspaceId];
  const access = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: "always",
    refetchInterval: 30000,
    queryFn: async ({ signal }): Promise<Access> => {
      const options = {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      };
      const open = (membership_id: string) =>
        client.POST("/api/workspaces/{workspace_id}/open", {
          ...options,
          params: { path: { workspace_id: workspaceId! } },
          body: { actor, workspace_id: workspaceId!, membership_id },
        });
      const opening = !opened.current;
      if (opening && workspaceId) lookingUp.current ??= lookUp(actor, workspaceId);
      // While the memberships are read, ask about the one this device remembers.
      const remembered = askAhead(lookingUp.current, opening, (kept) => {
        const { membership_id } = kept;
        const access = open(membership_id);
        // Whoever waits for it hears of it. Nobody may.
        access.catch(() => {});
        const context = { actor, workspace_id: workspaceId!, membership_id };
        const { signal } = options;
        return {
          access,
          // Before the instance is asked which of them are left.
          places: savedPlaces(actor, context),
          list: resumeList({ client, cache, signal }, context, kept),
        };
      });
      const { data, response } = await client.POST("/api/workspaces", {
        ...options,
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) refresh();
      if (!data) throw new Error("Cannot verify memberships");
      const { workspaces, ...own } = data;
      if (workspaceId === undefined) return { ...own, workspaces };
      const found = workspaces.find((w) => w.workspace_id === workspaceId);
      const denied = (others: Workspace[]): Access => {
        forgetWorkspace();
        return {
          ...own,
          workspaces: others,
          denied: opened.current ? "ended" : "unavailable",
        };
      };
      // This page keeps the membership it opened with. Rejoining starts another
      // one, which the person opens themselves.
      if (!found || (opened.current && opened.current !== found.membership_id))
        return denied(workspaces);
      const { membership_id } = found;
      // Whoever gets a permit to keep anything asks for access after that.
      const { kept, keeper, asked } = await remembered();
      if (kept && kept.membership_id !== membership_id) keeper?.renew();
      const ahead = kept?.membership_id === membership_id ? asked : undefined;
      const result = await (ahead?.access ?? open(membership_id));
      if (result.response.status === 401 && !signal.aborted) refresh();
      if (result.response.status === 403) return denied(workspaces.filter((w) => w !== found));
      const current = result.data;
      if (
        !current ||
        current.workspace_id !== workspaceId ||
        current.membership_id !== membership_id
      )
        throw new Error("Cannot verify workspace");
      const list = await ahead?.list();
      signal.throwIfAborted();
      if (list === "outdated") keeper?.renew();
      else if (list) {
        list.accept();
        device.current.first = list.first;
        device.current.places = ahead?.places;
      }
      // Whoever waited for changes in vain does not wait for a list as well.
      if (opening && (!ahead || list === "outdated")) {
        const context = { actor, workspace_id: workspaceId, membership_id };
        device.current.places = savedPlaces(actor, context);
        device.current.first = await readFirst({ client, cache, signal: options.signal }, context);
        signal.throwIfAborted();
      }
      device.current.keeper = keeper;
      opened.current = membership_id;
      return { ...own, workspaces, current };
    },
  });
  const memberships = access.data?.workspaces;
  // What someone did goes with their access, in this workspace and any other. What they wrote stays.
  useEffect(() => {
    if (memberships)
      forgetWork(
        cache,
        (ended) =>
          ended.actor.instance_id === instance_id &&
          !memberships.some((w) => w.membership_id === ended.membership_id),
      );
  }, [cache, instance_id, memberships]);
  useEffect(() => {
    if (!memberships) return;
    forgetPlaces({ instance_id, account_id }, memberships);
    void forget(
      (at, membership_id) =>
        at.instance_id === instance_id &&
        at.account_id === account_id &&
        !memberships.some(
          (w) =>
            w.workspace_id === at.workspace_id &&
            (!membership_id || w.membership_id === membership_id),
        ),
    );
    stripLeft(
      { instance_id, account_id },
      memberships.map((one) => one.membership_id),
      rules,
    );
  }, [instance_id, account_id, memberships, rules]);
  /** The instance refused this membership. That is final, whatever the next check can reach. */
  function lose() {
    forgetWorkspace();
    cache.setQueryData<Access>(
      queryKey,
      (known) =>
        known && {
          ...known,
          workspaces: known.workspaces.filter((w) => w.workspace_id !== workspaceId),
          denied: "ended",
        },
    );
    // Replaces any check that began before.
    void access.refetch();
  }
  /**
   * The instance answers again, so ask what it could not say before. An answer can be to a
   * question from before that, so this looks at what is known now and not at what was drawn.
   */
  function reached() {
    if (cache.getQueryState(queryKey)?.status === "error") void access.refetch();
  }
  /** Forget which membership this page opened with, so that it can open another one. */
  function startOver() {
    opened.current = undefined;
  }
  /** The workspace leaves the screen for a while. */
  function putAway() {
    // The page knows more by now, and reads it again when it is back.
    device.current.first = undefined;
    device.current.places = undefined;
  }
  return { access, device, refresh, lose, reached, startOver, putAway };
}
