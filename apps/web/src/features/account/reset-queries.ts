import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";

import { privateRequest } from "@/lib/api";

type Problem = components["schemas"]["Failure"]["error"];
export type Known = components["schemas"]["ResetPreview"] | { refused: Problem };

/** Why a link does not work. No reason says whose it was. */
export const refusals: Partial<Record<Problem, { title: string; text: string }>> = {
  reset_unknown: {
    title: "This link isn’t valid",
    text: "Part of it may be missing. Open the whole link again, or ask for a new one.",
  },
  reset_used: {
    title: "This link was already used",
    text: "Each link works once. If you set a password with it, sign in with that one. If someone else used it, ask for a new link now.",
  },
  reset_replaced: {
    title: "This link no longer works",
    text: "A newer link was made, this one was cancelled, or the password changed since. Use the latest link, or ask for a new one.",
  },
  reset_expired: {
    title: "This link has expired",
    text: "Ask for a new one.",
  },
};

export const resetKey = (id: number) => ["reset", id];
/** Whether the link works, and whose password it sets. */
export function useReset(
  client: SnowblocksApiClient,
  instanceId: string,
  { id, secret }: { id: number; secret: string },
  refetchOnWindowFocus: boolean,
) {
  return useQuery({
    queryKey: resetKey(id),
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus,
    queryFn: async ({ signal }): Promise<Known> => {
      const { data, error } = await client.POST("/api/password/link", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: { instance_id: instanceId, secret },
      });
      if (data) return data;
      if (error && (refusals[error.error] || error.error === "rate_limited"))
        return { refused: error.error };
      throw new Error("Cannot check the link");
    },
  });
}
