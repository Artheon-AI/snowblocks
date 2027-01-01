import { useQuery, type QueryClient, type QueryKey } from "@tanstack/react-query";

import { accounts, ownAccount } from "@/features/account/queries";
import { agents } from "@/features/agents/queries";
import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";
import type { TeamProps } from "./types";

const invitations = ["invitations"];
const members = ["members"];
export const leftKey = [...members, "left"];
/**
 * Read whatever names people again, because one of them changed, or an agent of whoever is here. The
 * instance says it in the same way when a setting of the workspace or of a block changed, so the
 * keys of those `settings` come along.
 */
export function peopleChanged(cache: QueryClient, settings: QueryKey[]) {
  for (const queryKey of [members, invitations, ownAccount, accounts, agents, ...settings])
    void cache.invalidateQueries({ queryKey });
}

/** The invitations of a workspace. Whoever shows them twice reads them once. */
export function useInvitations(
  { client, actor, workspace, signedOut, recheck }: TeamProps,
  enabled = true,
) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    enabled,
    queryKey: [...invitations, context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/invitations", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        return null;
      }
      if (!data) throw new Error("Invitations unavailable");
      return data;
    },
  });
}

/** The members of a workspace. Whoever shows them twice reads them once. */
export function useTeam(
  { client, actor, workspace, signedOut, recheck }: TeamProps,
  enabled = true,
) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    enabled,
    queryKey: [...members, context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/members", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        // Replace the list already on screen.
        return null;
      }
      if (!data) throw new Error("Team unavailable");
      return data;
    },
  });
}

/** Who left while nobody took over what they had. The key is one of the members, as it changes with them. */
export function useLeft({ client, actor, workspace, signedOut, recheck }: TeamProps) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    queryKey: [...leftKey, context],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/records/left", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        return null;
      }
      if (!data) throw new Error("Those who left unavailable");
      return data;
    },
  });
}
