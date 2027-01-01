import { getReadiness, type components } from "@snowblocks/api-client";
import { QueryClient, useQueries, type QueryClient as Cache } from "@tanstack/react-query";

import { called, type Person } from "@/components/person";
import { askStatusAgain, latestStatus } from "@/features/instance/queries";
import { forgetPlaces, resume } from "@/features/tabs/storage";
import { latestAccess } from "@/features/workspace/queries";
import { privateRequest } from "@/lib/api";
import { forgetNaming } from "@/lib/browser-id";
import { removeKeys } from "@/lib/browser-store";
import {
  hostOf,
  tooOld,
  useDesktop,
  type Connection,
  type Desktop,
  type Session,
  type TooOldSide,
} from "@/lib/desktop";
import { forget } from "@/sync/kept";
import { isWriting } from "@/sync/records/writings";
import { afterForms, useUnfinished } from "@/sync/unsaved";
import { forgetWork } from "@/sync/work";

type Actor = components["schemas"]["AccountContext"];
type Workspace = components["schemas"]["Workspace"];
/** What the app shows of an instance that is not on screen. Nothing else of it is read. */
type Overview =
  | { state: "signed_in"; actor: Actor; person: Person; workspaces: Workspace[] }
  | { state: "signed_out" | "replaced" | "attention" | "setup" | TooOldSide };

/** Only in memory, so it starts empty and no instance ever hears of it. */
export const overviews = new QueryClient();
const overviewsKey = ["overview"];
const overviewKey = ({ id }: Connection) => [...overviewsKey, id];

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
  if (now) forgetPlaces(now.actor, now.workspaces);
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
    const ready = await getReadiness({ client, ...options }).catch((error) => {
      const state = tooOld(error);
      if (state) return { state };
      throw error;
    });
    if ("state" in ready) return ready;
    if (!("instance_id" in ready)) return { state: "attention" };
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
    const { account_id } = ready;
    const actor = { instance_id, account_id };
    const { data, response } = await client.POST("/api/workspaces", {
      ...privateRequest,
      ...options,
      body: actor,
    });
    if (response.status === 401) return signedOut();
    if (!data) throw new Error("Cannot verify memberships");
    const { person, workspaces } = data;
    settled({ actor, workspaces });
    return { state: "signed_in", actor, person, workspaces };
  },
});

/** Remember what was on screen, so that the switcher has it at once. */
export function leave(connection: Connection, { cache }: Session) {
  const status = latestStatus(cache);
  // It was not on screen, so the switcher knows as much.
  if (!status) return;
  const access = latestAccess(cache);
  const key = overviewKey(connection);
  if ("account_id" in status && access) {
    const { instance_id, account_id } = status;
    overviews.setQueryData<Overview>(key, {
      state: "signed_in",
      actor: { instance_id, account_id },
      person: access.person,
      workspaces: access.workspaces,
    });
  }
  // What it was before says nothing about now.
  else overviews.removeQueries({ queryKey: key });
}

/** The page of this instance knows better from here on. An answer on its way must not count. */
export const enter = (connection: Connection) =>
  void overviews.cancelQueries({ queryKey: overviewKey(connection) });

/**
 * Let the page of an instance find out who answers there, unless it is doing so or knows
 * already. Nothing that this device keeps goes: the person decides about that.
 *
 * That takes the place of the page. While a form is open it waits, because what someone
 * typed would go with it. To them it is an outage until then: the host sends nothing to the
 * other installation, the form says what it could not confirm, and what they typed can be
 * copied.
 */
export const askAgain = (cache: Cache) => afterForms(cache, () => void askStatusAgain(cache));

/** Nothing of this connection may be shown or asked for again. */
export function drop(connection: Connection, session: Session | undefined) {
  overviews.removeQueries({ queryKey: overviewKey(connection) });
  if (!session) return;
  void session.cache.cancelQueries();
  forgetWork(session.cache, () => true);
  session.cache.clear();
}
/**
 * Remove what this device keeps of an installation: the copy, tabs, recent places and IDs. What
 * somebody wrote there and was not saved stays for them, unless they were asked about it.
 */
export function forgetInstance(instance: string) {
  void forget((at) => at.instance_id === instance);
  removeKeys((key) => key.includes(instance) && !isWriting(key));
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

/** How the connections are that are not on screen. */
export function useElsewhere(): { list: Elsewhere[]; refresh: () => void } {
  const desktop = useDesktop();
  const connections = desktop?.connections.filter((c) => c.id !== desktop.connection?.id) ?? [];
  const sessions = connections.map((c) => desktop!.sessionOf(c));
  const unfinished = useUnfinished(sessions.map((s) => s.cache));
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
    refresh: () => void overviews.refetchQueries({ queryKey: overviewsKey, type: "active" }),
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
      return "Logged out";
    case "replaced":
      return "Another Snowblocks answers there";
    case "client_too_old":
      return "Needs a newer app";
    case "server_too_old":
      return "Its server needs an update";
    case "attention":
      return "Not ready yet";
    case "setup":
      return "Not set up yet";
    case "signed_in":
      return known!.workspaces.length
        ? `Signed in as ${called(known!.person)}`
        : "No workspaces yet";
  }
}

/** Open a workspace of another instance where this person left it. */
export function goElsewhere(
  desktop: Desktop,
  connection: Connection,
  actor: Actor,
  workspace: Workspace,
) {
  const { search, state } = resume(actor, workspace);
  const query = new URLSearchParams(search as Record<string, string>).toString();
  const path = `/instances/${actor.instance_id}/workspaces/${workspace.workspace_id}`;
  desktop.open(connection, { path: path + (query && "?" + query), state });
}
