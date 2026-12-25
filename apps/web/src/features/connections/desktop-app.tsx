import type { SnowblocksApiClient } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, type AnyRouter, type RouterHistory } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { StatusPanel } from "@/components/status-panel";
import {
  createDesktopClient,
  DesktopContext,
  host,
  hostOf,
  type Connection,
  type Destination,
  type Session,
} from "@/lib/desktop";
import { carriedTo, holdOnly } from "@/lib/held-link";
import type { Invitation, SecretPage } from "@/lib/invitation";
import { newCache } from "@/lib/query-cache";
import { Address } from "./address";
import { Connect } from "./connect-form";
import { Connections } from "./connections";
import { askAgain, drop, enter, forgetInstance, leave, overviews } from "./elsewhere";
import { NeedsNewerServer } from "./too-old";

type Start = (address: string, client: SnowblocksApiClient, history: RouterHistory) => AnyRouter;
type Known = { connections: Connection[]; current: string | null };
/** What is on screen instead of an instance. "add" is for one more of them, or the first. */
type Page = "connections" | "add" | "move" | undefined;

/**
 * Chooses the instance before anything else runs, then hosts the shared client on it.
 *
 * Every connection has a client, a cache and a way of its own. Only one of them is on
 * screen. An answer that comes late finds the cache of the instance it is from, and a page
 * that is gone moves only the router it had.
 */
export function DesktopApp({
  start,
  show,
}: {
  start: Start;
  show: (router: AnyRouter, cache: QueryClient) => ReactNode;
}) {
  // undefined until the host answers.
  const [connections, setConnections] = useState<Connection[]>();
  const [visit, setVisit] = useState<{ key: number; connection: string; router: AnyRouter }>();
  const [page, setPage] = useState<Page>();
  const [moving, setMoving] = useState<Connection>();
  const [notice, setNotice] = useState("");
  /** The connection whose server is too old for what someone just asked for. */
  const [lacking, setLacking] = useState<string>();
  const [app] = useState(() => {
    const sessions = new Map<string, Session>();
    /** Newer than any render, for whoever comes back from the host. */
    let known: Connection[] = [];
    let on: Connection | undefined;
    let asked = 0;
    let applied = 0;
    let visits = 0;

    function sessionOf(connection: Connection) {
      let session = sessions.get(connection.id);
      if (!session) {
        const cache = newCache();
        const client = createDesktopClient(connection, {
          gone: () => void refresh(),
          // Only the page of this very connection has a status in this cache.
          stopped: () => askAgain(cache),
          lacking: () => setLacking(connection.id),
        });
        session = { client, cache };
        sessions.set(connection.id, session);
      }
      return session;
    }
    function open(connection: Connection, { path = "/", state, carried }: Destination = {}) {
      if (on && on.id !== connection.id && known.some((c) => c.id === on!.id))
        leave(on, sessionOf(on));
      enter(connection);
      // A link or a page of the previous instance means nothing at the next one.
      holdOnly(carried);
      const history = createMemoryHistory({ initialEntries: [path] });
      if (state) history.replace(path, state);
      on = connection;
      setVisit({
        // A router starts only once it is mounted.
        key: ++visits,
        connection: connection.id,
        router: start(connection.address, sessionOf(connection).client, history),
      });
      setPage(undefined);
      setNotice("");
      setLacking(undefined);
      host.select(connection.id).catch((error) => {
        if (error === "moved") void refresh();
      });
    }
    /**
     * Read the list again. Another run of the app may have changed it, so what is gone from
     * it is dropped here too. `next` takes the place of the connection on screen.
     */
    async function refresh(next?: Connection): Promise<Known> {
      const own = ++asked;
      const answer = await host.connections().catch(() => ({ connections: known, current: null }));
      if (own < applied) return answer;
      applied = own;
      const before = known;
      if (JSON.stringify(before) !== JSON.stringify(answer.connections)) known = answer.connections;
      const gone = before.filter((c) => !known.some((other) => other.id === c.id));
      flushSync(() => {
        setConnections(known);
        const current = on;
        if (current && gone.some((c) => c.id === current.id)) {
          on = undefined;
          const same = known.find((c) => current.instance && c.instance === current.instance);
          const successor = next ?? same;
          if (successor) open(successor);
          else {
            holdOnly();
            setVisit(undefined);
            setPage("connections");
          }
        } else on = known.find((c) => c.id === current?.id);
      });
      // Nothing on screen writes any of it again.
      for (const connection of gone) {
        drop(connection, sessions.get(connection.id));
        sessions.delete(connection.id);
        const { instance } = connection;
        if (instance && !known.some((c) => c.instance === instance)) forgetInstance(instance);
      }
      return answer;
    }
    /** The first page: what the address of the window asks for, or where they were last. */
    async function launch() {
      const { pathname, search } = window.location;
      const { connections, current } = await refresh();
      const named = connections.find((c) => c.instance && pathname.includes(c.instance));
      const first = named ?? connections.find((c) => c.id === current) ?? connections[0];
      if (first) open(first, { path: pathname + search, carried: carriedTo(pathname) });
      else setPage("add");
    }
    /** Go on in one that was just added, moved or found. */
    async function arrive(connection: Connection, to?: Destination) {
      await refresh(connection);
      open(connection, to);
    }
    return {
      ...{ sessionOf, open, refresh, launch, arrive },
      manage: () => {
        if (on) leave(on, sessionOf(on));
        setNotice("");
        setPage("connections");
      },
      async follow(page: SecretPage, link: Invitation) {
        const to = { path: page, carried: { page, link } };
        const own = known.find((c) => c.instance === link.instance);
        if (own) return () => open(own, to);
        // Only the address goes to the host. The page there compares the instance first.
        const chosen = await host.connect(link.address ?? "");
        // Like the host's own plain error codes.
        // oxlint-disable-next-line typescript/only-throw-error
        if (chosen.result === "known") throw "replaced";
        await refresh();
        return () => open(chosen.connection, to);
      },
      async settle({ id }: Connection, instance: string) {
        const connection = await host.trust(id, instance);
        await refresh();
        return connection;
      },
      async replace({ id }: Connection, instance: string) {
        const next = await host.trust(id, instance).catch(async (error) => {
          // Another run of the app has just connected to it, and the page says where.
          if (error === "known") await refresh();
          throw error;
        });
        await refresh(next);
      },
      forget: async (connection: Connection) => {
        const { ended } = await host.forget(connection.id);
        await refresh();
        setNotice(
          ended
            ? `${hostOf(connection)} is forgotten.`
            : `${hostOf(connection)} is forgotten. You may still be signed in there. To end that, sign in there in your browser and log this app out under Active sessions.`,
        );
      },
    };
  });
  useEffect(() => {
    overviews.clear();
    void app.launch();
    const look = () => void app.refresh();
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [app]);
  const connection = connections?.find((c) => c.id === visit?.connection);
  const shown = page ? undefined : connection;
  const context = useMemo(
    () => connections && { connection: shown, connections, ...app },
    [app, shown, connections],
  );
  if (!context || (!visit && !page)) return <StatusPanel>{null}</StatusPanel>;
  if (page === "add" || !context.connections.length)
    return (
      <Connect
        {...{ connections: context.connections, notice, app }}
        back={context.connections.length ? () => setPage("connections") : undefined}
      />
    );
  const list = () => {
    setMoving(undefined);
    setPage("connections");
  };
  if (page === "move" && moving)
    return (
      <Address
        {...{ connections: context.connections, app, moved: moving }}
        way="existing"
        back={list}
      />
    );
  return (
    <DesktopContext value={context}>
      {shown && visit ? (
        <Fragment key={visit.key}>
          {show(visit.router, app.sessionOf(shown).cache)}
          {lacking === shown.id && (
            <NeedsNewerServer host={hostOf(shown)} dismiss={() => setLacking(undefined)} />
          )}
        </Fragment>
      ) : (
        <Connections
          {...{ notice, current: connection }}
          open={(to) => (to.id === connection?.id ? setPage(undefined) : app.open(to))}
          add={() => {
            setNotice("");
            setPage("add");
          }}
          move={(from) => {
            setNotice("");
            setMoving(from);
            setPage("move");
          }}
          forget={app.forget}
          back={connection && (() => setPage(undefined))}
        />
      )}
    </DesktopContext>
  );
}
