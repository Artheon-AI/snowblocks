import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";

import { privateRequest } from "@/lib/api";

type Actor = components["schemas"]["AccountContext"];
type Details = components["schemas"]["AccountDetails"];

export const sessionsKey = (actor: Actor) => ["sessions", actor];
/** Where someone is signed in. */
export function useSessions(client: SnowblocksApiClient, actor: Actor, refresh: () => void) {
  return useQuery({
    queryKey: sessionsKey(actor),
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/sessions", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) refresh();
      if (!data) throw new Error("Sessions unavailable");
      return data;
    },
  });
}

export const ownAccount = ["account"];
/** What the instance has of someone's own account. */
export function useAccount(client: SnowblocksApiClient, actor: Actor, signedOut: () => void) {
  return useQuery<Details>({
    queryKey: [...ownAccount, actor],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/account", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      if (!data) throw new Error("Account unavailable");
      return data;
    },
  });
}

export const accounts = ["accounts"];
export const accountsKey = (actor: Actor) => [...accounts, actor];
/** All accounts of the instance, for whoever may help people who are locked out. */
export function useAccounts(
  client: SnowblocksApiClient,
  actor: Actor,
  { signedOut, recheck }: { signedOut: () => void; recheck: () => void },
) {
  return useQuery({
    queryKey: accountsKey(actor),
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/accounts", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      if (response.status === 403) {
        if (!signal.aborted) recheck();
        return null;
      }
      if (!data) throw new Error("Accounts unavailable");
      return data;
    },
  });
}
