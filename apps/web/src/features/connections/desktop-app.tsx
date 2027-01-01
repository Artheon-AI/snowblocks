import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { createMemoryHistory, type AnyRouter, type RouterHistory } from "@tanstack/react-router";
import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { Frame } from "@/components/status-panel";
import { latestStatus } from "@/features/instance/queries";
import { Away } from "@/features/machine/away";
import { SetUp } from "@/features/machine/set-up";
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
import { readSecret, type Invitation, type SecretPage } from "@/lib/invitation";
import {
  comesBack,
  isOwn,
  machineHost,
  nameOwn,
  noMachine,
  troubleIn,
  type Machine,
  type Ready,
  type Trouble,
} from "@/lib/machine";
import { newCache } from "@/lib/query-cache";
import { watchUpdates } from "@/lib/updating";
import { afterForms, useAskBeforeLeaving } from "@/sync/unsaved";
import { Address } from "./address";
import { Connect } from "./connect-form";
import { Connections } from "./connections";
import { askAgain, drop, enter, forgetInstance, leave, overviews } from "./elsewhere";
import { NeedsNewerServer } from "./too-old";

type Start = (address: string, client: SnowblocksApiClient, history: RouterHistory) => AnyRouter;
type Known = { connections: Connection[]; current: string | null };
/** What is on screen instead of an instance. "add" is for one more of them, or the first. */
type Page = "connections" | "add" | "move" | "machine" | "interrupted" | undefined;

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
  show: (router: AnyRouter, session: Session) => ReactNode;
}) {
  // undefined until the host answers.
  const [connections, setConnections] = useState<Connection[]>();
  const [visit, setVisit] = useState<{ key: number; connection: string; router: AnyRouter }>();
  const [page, setPage] = useState<Page>();
  const [moving, setMoving] = useState<Connection>();
  const [notice, setNotice] = useState("");
  /** The connection whose server is too old for what someone just asked for. */
  const [lacking, setLacking] = useState<string>();
  const [machine, setMachine] = useState(noMachine);
  const [failure, setFailure] = useState<Trouble>();
  /** Whether the instance on screen is the one on this machine, and that does not run. */
  const [away, setAway] = useState(false);
  const [app] = useState(() => {
    const sessions = new Map<string, Session>();
    /** Newer than any render, for whoever comes back from the host. */
    let known: Connection[] = [];
    let on: Connection | undefined;
    let asked = 0;
    let applied = 0;
    let visits = 0;
    let router: AnyRouter | undefined;
    let own = noMachine;
    let looks = 0;
    /** Something is being done to it, so what it looks like meanwhile means nothing. */
    let acting = false;
    let isAway = false;

    function sessionOf(connection: Connection) {
      let session = sessions.get(connection.id);
      if (!session) {
        const cache = newCache();
        const client = createDesktopClient(connection, {
          gone: () => void refresh(),
          // Only the page of this very connection has a status in this cache.
          stopped: () => askAgain(cache),
          lacking: () => setLacking(connection.id),
          silent: () => {
            if (isOwn(connection.address)) void look();
          },
        });
        session = { client: watchUpdates(client), cache };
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
      router = start(connection.address, sessionOf(connection).client, history);
      // A router starts only once it is mounted.
      setVisit({ key: ++visits, connection: connection.id, router });
      leaveOut(isOwn(connection.address) && !runs());
      setPage(undefined);
      setNotice("");
      setLacking(undefined);
      host.select(connection.id).catch((error) => {
        if (error === "moved") void refresh();
      });
    }
    /** Whether a page of it can be on screen. One that was there before stays until it is back. */
    function runs() {
      if (!comesBack(own)) return own.condition === "running";
      return !!on && !isAway && !!latestStatus(sessionOf(on).cache);
    }
    function leaveOut(value: boolean) {
      isAway = value;
      setAway(value);
    }
    /**
     * How the server on this machine is now. The page follows, once nobody types in a form, or
     * `atOnce` if they did this themselves.
     */
    async function look(atOnce = false): Promise<Machine> {
      const at = ++looks;
      const now = (await machineHost.look().catch(() => null)) ?? own;
      if (at < looks) return now;
      own = now;
      nameOwn(now.address);
      setMachine(now);
      if (comesBack(now))
        setTimeout(() => {
          if (at === looks) void look();
        }, 1000);
      const here = on && isOwn(on.address) ? on : undefined;
      if (acting || !here) return now;
      if (runs()) {
        // It begins anew where it was.
        if (isAway) open(here, { path: router?.history.location.href ?? "/" });
      } else if (atOnce) leaveOut(true);
      else if (!isAway)
        afterForms(sessionOf(here).cache, () => {
          if (on?.id === here.id && !runs()) leaveOut(true);
        });
      return now;
    }
    async function act(work: () => Promise<unknown>) {
      acting = true;
      setFailure(undefined);
      try {
        await work();
      } catch (error) {
        setFailure(troubleIn(error));
        throw error;
      } finally {
        acting = false;
        await look(true);
      }
    }
    /** Go to the one on this machine, which runs now. */
    async function enterOwn({ address, link }: Ready) {
      let chosen = await host.connect(address);
      // It got another port since.
      if (chosen.result === "known") chosen = await host.connect(address, chosen.connection.id);
      await look();
      const carried = link ? readSecret("/setup", link) : undefined;
      const to: Destination | undefined = carried && {
        path: "/setup",
        carried: { page: "/setup", link: carried },
      };
      await arrive(chosen.connection, to);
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
      const [{ connections, current }] = await Promise.all([refresh(), look()]);
      const named = connections.find((c) => c.instance && pathname.includes(c.instance));
      const first = named ?? connections.find((c) => c.id === current) ?? connections[0];
      if (first) open(first, { path: pathname + search, carried: carriedTo(pathname) });
      else setPage(own.condition === "unfinished" ? "interrupted" : "add");
    }
    /** Go on in one that was just added, moved or found. */
    async function arrive(connection: Connection, to?: Destination) {
      await refresh(connection);
      open(connection, to);
    }
    return {
      ...{ sessionOf, open, refresh, launch, arrive, look, enterOwn },
      /** Of every instance that was on screen. Files go on to one while they look at another. */
      caches: () => [...sessions.values()].map(({ cache }) => cache),
      ownServer: {
        start: () => act(machineHost.start),
        repair: () => act(async () => enterOwn(await machineHost.setUp())),
        stop: () => act(machineHost.stop),
        startAtLogin: (value: boolean) => act(() => machineHost.startAtLogin(value)),
        remove: async (data: boolean) => {
          const connection = known.find((c) => isOwn(c.address));
          await act(() => machineHost.remove(data));
          // Nothing answers there any more, and its session went with it or is of no use.
          if (connection) await host.forget(connection.id).catch(() => undefined);
          await refresh();
          setNotice(
            data
              ? "Snowblocks and its data are removed from this machine."
              : "Snowblocks is removed. Its data is still on this machine.",
          );
        },
        link: async () => {
          const link = await machineHost.link();
          return link ? readSecret("/setup", link) : undefined;
        },
      },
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
  useAskBeforeLeaving(app.caches);
  useEffect(() => {
    overviews.clear();
    void app.launch();
    const look = () => {
      void app.refresh();
      void app.look();
    };
    window.addEventListener("focus", look);
    return () => window.removeEventListener("focus", look);
  }, [app]);
  const connection = connections?.find((c) => c.id === visit?.connection);
  const shown = page ? undefined : connection;
  const context = useMemo(
    () =>
      connections && {
        connection: shown,
        connections,
        ...app,
        own: { ...app.ownServer, machine, failure },
      },
    [app, shown, connections, machine, failure],
  );
  if (!context || (!visit && !page)) return <Frame />;
  if (page === "machine" || page === "interrupted")
    return (
      <SetUp
        interrupted={page === "interrupted"}
        look={app.look}
        ready={app.enterOwn}
        caches={context.connections.map((one) => app.sessionOf(one).cache)}
        back={page === "machine" || context.connections.length ? () => setPage("add") : undefined}
      />
    );
  if (page === "add" || !context.connections.length)
    return (
      <Connect
        {...{ connections: context.connections, notice, app }}
        setUp={
          machine.condition === "unsupported" || context.connections.some((c) => isOwn(c.address))
            ? undefined
            : () => setPage("machine")
        }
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
          {away ? (
            <Away desktop={context} connection={shown} />
          ) : (
            show(visit.router, app.sessionOf(shown))
          )}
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
