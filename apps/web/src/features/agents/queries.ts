import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";

import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

export type Agent = components["schemas"]["Agent"];
export type Whose = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  signedOut: () => void;
};

export const agents = ["agents"];

/** The agents that work as this person. Whoever shows them twice reads them once. */
export function useAgents({ client, actor, signedOut }: Whose, enabled = true) {
  const whileShown = useWhileShown();
  return useQuery({
    enabled,
    queryKey: [...agents, actor],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/agents", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (!data) throw new Error("Agents unavailable");
      return data;
    },
  });
}
