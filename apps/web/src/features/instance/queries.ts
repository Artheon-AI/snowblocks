import {
  getHealth,
  getReadiness,
  type Readiness,
  type SnowblocksApiClient,
} from "@snowblocks/api-client";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef } from "react";

import { readId, saveId } from "@/lib/browser-id";
import { tooOld, useDesktop, type TooOldSide } from "@/lib/desktop";
import { latestIn } from "@/lib/query-cache";
import { forget } from "@/sync/kept";
import { forgetWork } from "@/sync/work";

/** Who answers at an address, and who is signed in there. */
export type Status =
  | (Readiness & { notice?: string })
  | { status: "replacement"; instance_id: string }
  /** In the desktop app, which asks before it says anything about a person. */
  | { status: TooOldSide };

/** Whether it only takes a moment, without anybody doing something. */
export const comesByItself = (status?: Status | null) =>
  status?.status === "starting" || status?.status === "updating";

const statuses = ["instance-status"];
const statusKey = (apiBaseUrl: string) => [...statuses, apiBaseUrl];
export const latestStatus = (cache: QueryClient) => latestIn<Status>(cache, statuses);
const stopped: Status["status"][] = ["replacement", "client_too_old", "server_too_old"];
/** Find out again, unless the page is doing so or knows already why nothing more is sent. */
export const askStatusAgain = (cache: QueryClient) =>
  cache.resetQueries({
    queryKey: statuses,
    predicate: ({ state }) => !!state.data && !stopped.includes((state.data as Status).status),
  });

/** Read everything else again. While the status is asked for, the whole page makes room for it. */
export const askRestAgain = (cache: QueryClient) =>
  cache.invalidateQueries({ predicate: ({ queryKey }) => queryKey[0] !== statuses[0] });

function sideOrThrow(error: unknown) {
  const side = tooOld(error);
  if (side) return side;
  throw error;
}

/** The instance at this address, and the way to say that it or the account changed. */
export function useInstanceStatus(apiBaseUrl: string, apiClient: SnowblocksApiClient) {
  const desktop = useDesktop();
  // On desktop the host remembers this. Earlier versions of the app did so here.
  const connectionKey = "snowblocks:instance" + (desktop ? ":" + apiBaseUrl : "");
  const channelName = "snowblocks:account" + (desktop ? ":" + apiBaseUrl : "");
  const accountChannel = useRef<BroadcastChannel | null>(null);
  const cache = useQueryClient();
  const reset = useCallback(() => {
    void cache.resetQueries({ queryKey: statusKey(apiBaseUrl) });
  }, [cache, apiBaseUrl]);
  useEffect(() => {
    const channel = new BroadcastChannel(channelName);
    accountChannel.current = channel;
    channel.onmessage = reset;
    function restored(event: PageTransitionEvent) {
      if (event.persisted) reset();
    }
    window.addEventListener("pageshow", restored);
    return () => {
      accountChannel.current = null;
      channel.close();
      window.removeEventListener("pageshow", restored);
    };
  }, [reset, channelName]);

  const expectedSession = useRef<string | undefined>(undefined);
  function changed(message?: string) {
    expectedSession.current = message;
    accountChannel.current?.postMessage("refresh");
    reset();
  }
  const confirmed = useRef(desktop?.connection?.instance ?? null);
  function confirmInstance(id: string) {
    confirmed.current = id;
    saveId("localStorage", connectionKey, id);
  }

  const query = useQuery<Status | null>({
    gcTime: 0,
    refetchInterval: (query) => (comesByItself(query.state.data) ? 500 : false),
    queryKey: statusKey(apiBaseUrl),
    queryFn: async ({ signal }) => {
      const options = { client: apiClient, signal };
      const side = await getHealth(options).then(() => undefined, sideOrThrow);
      if (side) return { status: side };
      let result = await getReadiness(options).catch(() => null);
      if (!signal.aborted && result && "instance_id" in result) {
        if (desktop?.connection && !confirmed.current) {
          // The host sends this device's session only once it knows whom it is for.
          const { instance } = await desktop.settle(
            desktop.connection,
            readId("localStorage", connectionKey) ?? result.instance_id,
          );
          confirmed.current = instance;
          saveId("localStorage", connectionKey);
          result = await getReadiness(options).catch(() => null);
          if (signal.aborted || !result || !("instance_id" in result)) return result;
        }
        confirmed.current ??= readId("localStorage", connectionKey) ?? null;
        if (!confirmed.current) confirmInstance(result.instance_id);
        if (confirmed.current !== result.instance_id) {
          // In the app its own instance can be elsewhere now, and the person decides about it.
          if (desktop) return { status: "replacement", instance_id: result.instance_id };
          const earlier = confirmed.current;
          void forget((at) => at.instance_id === earlier);
          forgetWork(cache, ({ actor }) => actor.instance_id === earlier);
          return { status: "replacement", instance_id: result.instance_id };
        }
        const notice = expectedSession.current;
        expectedSession.current = undefined;
        if (notice && (result.status === "claimed" || result.status === "session_ended"))
          return { ...result, notice };
      }
      return result;
    },
    networkMode: "always",
  });
  /** Another installation answers here, and the person goes on with it. */
  function accept(id: string) {
    expectedSession.current = undefined;
    confirmInstance(id);
    reset();
  }
  /** They have a workspace now. The instance is only asked about that when the page opens. */
  const begun = useCallback(
    () =>
      cache.setQueryData<Status | null>(statusKey(apiBaseUrl), (known) =>
        known?.status === "resume_setup" ? { ...known, status: "signed_in" } : known,
      ),
    [cache, apiBaseUrl],
  );
  return { query, reset, changed, accept, begun };
}
