import { getReadiness, type components } from "@snowblocks/api-client";
import { QueryClient, useQueries, type QueryClient as Cache } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

import { resume } from "@/components/station/navigation";
import { forgetWork, type Work, type workKey } from "@/components/station/pending";
import { privateRequest } from "@/components/account";
import { hostOf, useDesktop, type Connection, type Desktop, type Session } from "@/lib/desktop";
import { forgetNaming } from "@/lib/browser-id";
import { removeNaming } from "@/lib/browser-store";
import { forget } from "@/lib/kept";

type Actor = components["schemas"]["AccountContext"];
type Workspace = components["schemas"]["Workspace"];
/** What the app shows of an instance that is not on screen. Nothing else of it is read. */
type Overview =
  | { state: "signed_in"; actor: Actor; username: string; workspaces: Workspace[] }
  | { state: "signed_out" | "replaced" | "attention" | "setup" };

/** Only in memory, so it starts empty and no instance ever hears of it. */
export const overviews = new QueryClient();
const overviewKey = ({ id }: Connection) => ["overview", id];

/**
 * Drop what this device has of access that ended: unfinished work and the kept copy.
 * Only what the instance itself just said counts.
 */
function settle(
  cache: Cache,
  instance: string,
  now: { actor: Actor; workspaces: Workspace[] } | null,
) {
  const stays = (at: Actor, holds: (w: Workspace) => boolean) =>
    !!now && at.account_id === now.actor.account_id && now.workspaces.some(holds);
  forgetWork(
    cache,
    ({ actor, membership_id }) =>
      actor.instance_id === instance && !stays(actor, (w) => w.membership_id === membership_id),
  );
  void forget(
    (at, membership_id) =>
      at.instance_id === instance &&
      !stays(
        at,
        (w) =>
          w.workspace_id === at.workspace_id &&
          (!membership_id || w.membership_id === membership_id),
      ),
  );
}

/** Two small questions, one minute apart. They stop while the app is out of sight. */
const overviewOf = (connection: Connection, { client, cache }: Session) => ({
  queryKey: overviewKey(connection),
  networkMode: "always" as const,
  retry: false,
  gcTime: Infinity,
  staleTime: 5000,
  refetchInterval: 60_000,
  refetchOnWindowFocus: true,
  refetchOnReconnect: "always" as const,
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<Overview> => {
    const options = { signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]) };
    const ready = await getReadiness({ client, ...options });
    if (ready.status === "starting" || ready.status === "needs_attention")
      return { state: "attention" };
    const { instance_id } = ready;
    if (connection.instance && connection.instance !== instance_id) return { state: "replaced" };
    if (ready.status === "setup_required") return { state: "setup" };
    // Whoever opened this instance meanwhile knows better, and the answer comes too late.
    const settled = (now: Parameters<typeof settle>[2]) => {
      signal.throwIfAborted();
      if (connection.instance) settle(cache, instance_id, now);
    };
    const signedOut = (): Overview => (settled(null), { state: "signed_out" });
    if (ready.status === "claimed" || ready.status === "session_ended") return signedOut();
    const { account_id, username } = ready;
    const actor = { instance_id, account_id };
    const { data, response } = await client.POST("/api/workspaces", {
      ...privateRequest,
      ...options,
      body: actor,
    });
    if (response.status === 401) return signedOut();
    if (!data) throw new Error("Cannot verify memberships");
    const { workspaces } = data;
    settled({ actor, workspaces });
    return { state: "signed_in", actor, username, workspaces };
  },
});

/** Remember what was on screen, so that the switcher has it at once. */
export function leave(connection: Connection, { cache }: Session) {
  const latest = (key: string) =>
    cache
      .getQueriesData<Record<string, unknown>>({ queryKey: [key] })
      .findLast(([, data]) => !!data)?.[1];
  const status = latest("instance-status");
  // It was not on screen, so the switcher knows as much.
  if (!status) return;
  const access = latest("workspaces");
  const key = overviewKey(connection);
  if ("account_id" in status && access)
    overviews.setQueryData<Overview>(key, {
      state: "signed_in",
      actor: { instance_id: status.instance_id as string, account_id: status.account_id as string },
      username: status.username as string,
      workspaces: access.workspaces as Workspace[],
    });
  // What it was before says nothing about now.
  else overviews.removeQueries({ queryKey: key });
}

/** The page of this instance knows better from here on. An answer on its way must not count. */
export const enter = (connection: Connection) =>
  void overviews.cancelQueries({ queryKey: overviewKey(connection) });

/**
 * Let the page of an instance find out who answers there, unless it is doing so or knows
 * already. Nothing that this device keeps goes: the person decides about that.
 */
export const askAgain = (cache: Cache) =>
  void cache.resetQueries({
    queryKey: ["instance-status"],
    predicate: ({ state }) =>
      !!state.data && (state.data as { status: string }).status !== "replacement",
  });

/** Nothing of this connection may be shown or asked for again. */
export function drop(connection: Connection, session: Session | undefined) {
  overviews.removeQueries({ queryKey: overviewKey(connection) });
  if (!session) return;
  void session.cache.cancelQueries();
  session.cache.clear();
}
/** Remove what this device keeps of an installation: the copy, tabs, recent places and IDs. */
export function forgetInstance(instance: string) {
  void forget((at) => at.instance_id === instance);
  removeNaming(instance);
  forgetNaming(instance);
}

export type Elsewhere = {
  connection: Connection;
  host: string;
  /** "checking" and "offline" are about this moment. The rest is what it said last. */
  state: Overview["state"] | "checking" | "offline";
  /** What was known last, also while it is offline. */
  known: Extract<Overview, { state: "signed_in" }> | undefined;
  /** How many changes are not known to be saved, by membership. */
  unfinished: Record<string, number>;
};

/** All changes in an instance that would be lost with it, in words. */
export const unsaved = ({ unfinished }: Pick<Elsewhere, "unfinished">) =>
  changes(Object.values(unfinished).reduce((sum, n) => sum + n, 0));
export const useUnsaved = (session: Session) =>
  unsaved({ unfinished: useUnfinished([session])[0]! });
export const changes = (n: number | undefined) =>
  n ? `${String(n)} ${n === 1 ? "change" : "changes"}` : undefined;

const count = ({ edits, rail }: Work) => edits.length + rail.acts.length;
function useUnfinished(sessions: Session[]) {
  const caches = sessions.map((s) => s.cache);
  const text = useSyncExternalStore(
    (changed: () => void) => {
      const ends = caches.map((cache) => cache.getQueryCache().subscribe(changed));
      return () => ends.forEach((end) => end());
    },
    () =>
      JSON.stringify(
        caches.map((cache) =>
          Object.fromEntries(
            cache
              .getQueriesData<Work>({ queryKey: ["work"] })
              .flatMap(([key, work]) =>
                work && count(work)
                  ? [[(key as unknown as ReturnType<typeof workKey>)[1].membership_id, count(work)]]
                  : [],
              ),
          ),
        ),
      ),
  );
  return JSON.parse(text) as Record<string, number>[];
}

/** How the connections are that are not on screen. */
export function useElsewhere(): { list: Elsewhere[]; refresh: () => void } {
  const desktop = useDesktop();
  const connections = desktop?.connections.filter((c) => c.id !== desktop.connection?.id) ?? [];
  const sessions = connections.map((c) => desktop!.sessionOf(c));
  const unfinished = useUnfinished(sessions);
  const answers = useQueries(
    { queries: connections.map((c, i) => overviewOf(c, sessions[i]!)) },
    overviews,
  );
  return {
    list: connections.map((connection, i) => {
      const { data, isError, isPending } = answers[i]!;
      return {
        connection,
        host: hostOf(connection),
        state: isError ? "offline" : isPending ? "checking" : data!.state,
        known: data?.state === "signed_in" ? data : undefined,
        unfinished: unfinished[i]!,
      };
    }),
    refresh: () => void overviews.refetchQueries({ queryKey: ["overview"], type: "active" }),
  };
}

/** What someone can expect of a connection, in a few words. */
export function describeState({ state, known }: Elsewhere) {
  switch (state) {
    case "checking":
      return "Checking…";
    case "offline":
      return "Can’t be reached now";
    case "signed_out":
      return "Signed out";
    case "replaced":
      return "Another Snowblocks answers there";
    case "attention":
      return "Not ready yet";
    case "setup":
      return "Not set up yet";
    case "signed_in":
      return known!.workspaces.length ? `Signed in as ${known!.username}` : "No workspaces yet";
  }
}

/** Open a workspace of another instance where this person left it. */
export function goElsewhere(
  desktop: Desktop,
  connection: Connection,
  actor: Actor,
  { workspace_id }: Workspace,
) {
  const { search, state } = resume(actor, workspace_id);
  const query = new URLSearchParams(search as Record<string, string>).toString();
  const path = `/instances/${actor.instance_id}/workspaces/${workspace_id}`;
  desktop.open(connection, { path: path + (query && "?" + query), state });
}
