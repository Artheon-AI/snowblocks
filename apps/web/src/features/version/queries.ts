import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";

import { ask, privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

export type Version = components["schemas"]["VersionState"];
export type VersionProps = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
};

/**
 * Which version the instance runs and how to get a newer one. Only an administrator may ask, so
 * nobody else does.
 */
export function useVersion({ client, actor, ...access }: VersionProps, enabled = true) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const queryKey = ["version", actor];
  const signedOut = () => whileShown(access.signedOut);
  const { data } = useQuery<Version>({
    queryKey,
    enabled,
    networkMode: "always",
    refetchOnWindowFocus: true,
    // The service notices a request within a second or so, and then says how far it is.
    refetchInterval: ({ state }) => (state.data?.updating ? 1000 : 60_000),
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/version", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: { actor },
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      if (response.status === 403) whileShown(access.recheck);
      if (!data) throw new Error("Version unavailable");
      return data;
    },
  });
  const note = (change: (known: Version) => Version) =>
    cache.setQueryData<Version>(queryKey, (known) => known && change(known));
  // Looking for a newer version can take the server a while.
  const options = () => ({ ...privateRequest, signal: AbortSignal.timeout(20000) });
  /** Change something, and read how it is now whatever became of that. */
  async function change(request: Parameters<typeof ask>[0]) {
    const why = await ask(request, signedOut);
    if (why === "forbidden") whileShown(access.recheck);
    await cache.invalidateQueries({ queryKey });
    return why;
  }
  return { version: data, note, options, change };
}
