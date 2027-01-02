import type { components, SnowblocksApiClient } from "@snowblocks/api-client";

import { privateRequest } from "@/lib/api";
import { beginLeaving } from "@/sync/records/writings";

// A shared cookie can change in another tab. Never queue a second sign-in
// or sign-out behind an operation from an earlier account. Another instance has
// accounts of its own.
export function changeSession<T>(instance: string, run: () => Promise<T>) {
  return navigator.locks.request(
    "snowblocks:account:" + instance,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) throw new Error("Another tab is changing accounts.");
      return run();
    },
  );
}

/** End the session of this browser or app, so that someone can use another account. */
export function signOutHere(
  client: SnowblocksApiClient,
  actor: components["schemas"]["AccountContext"],
) {
  return changeSession(actor.instance_id, async () => {
    const options = { ...privateRequest, signal: AbortSignal.timeout(15000) };
    const { data, response } = await client.POST("/api/sessions", {
      ...options,
      body: actor,
    });
    if (response.status === 401) return;
    const session = data?.find((s) => s.current);
    if (!session) throw new Error("Sessions unavailable");
    beginLeaving(actor);
    const ended = await client.POST("/api/sessions/revoke", {
      ...options,
      body: { actor, session_id: session.id },
    });
    if (![204, 401].includes(ended.response.status)) throw new Error("Could not sign out");
  });
}
