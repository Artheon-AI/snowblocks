import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";

import { onlyThisComputer } from "@/lib/address";
import { privateRequest } from "@/lib/api";
import { useDesktop } from "@/lib/desktop";

type Actor = components["schemas"]["AccountContext"];
export type Addresses = components["schemas"]["Addresses"];

const isIp = (host: string) => /^\d+(\.\d+){3}$/.test(host);
/** What an address is to the people who use it. */
export const noteOf = (host: string) => (isIp(host) ? "Your server’s IP address" : "Your domain");

export const addressKey = (actor: Actor) => ["address", actor];
/** Where people open this instance. Until it has said so, the address in use is the only one. */
export function useAddresses(client: SnowblocksApiClient, actor: Actor, signedOut: () => void) {
  const connection = useDesktop()?.connection;
  const inUse = connection ? new URL(connection.address).host : window.location.host;
  const { data } = useQuery<Addresses>({
    queryKey: addressKey(actor),
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/address", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      if (!data) throw new Error("Address unavailable");
      return data;
    },
  });
  const server = data?.address?.replace("https://", "");
  const known = data ? [data.domain, server] : onlyThisComputer("https://" + inUse) ? [] : [inUse];
  return {
    /** What people are given comes first. None if only the machine of the instance opens it. */
    hosts: known.filter((host) => !!host) as string[],
    domain: data?.domain,
    /** Where the record of a domain leads. */
    ip: server && isIp(server) ? server : undefined,
  };
}
