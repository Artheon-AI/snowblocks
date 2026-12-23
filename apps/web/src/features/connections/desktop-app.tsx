import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient } from "@snowblocks/api-client";
import type { QueryClient } from "@tanstack/react-query";
import { createMemoryHistory, type AnyRouter, type RouterHistory } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { flushSync } from "react-dom";

import { Losing } from "@/sync/losing";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import {
  createDesktopClient,
  describeConnection,
  DesktopContext,
  host,
  hostOf,
  type Connection,
  type Desktop,
  type Destination,
  type Session,
} from "@/lib/desktop";
import { askAgain, drop, enter, forgetInstance, leave, overviews } from "./elsewhere";
import { continueHere } from "@/lib/focus";
import { heldInvitation, hold, readLink, readPlace, type Invitation } from "@/lib/invitation";
import { newCache } from "@/lib/query-cache";
import { useWhileShown } from "@/lib/while-shown";
import { Connections } from "./connections";
import { OutsideLink } from "@/components/outside";

const usual = "http://127.0.0.1:3001";
const guide = "https://github.com/Artheon-AI/snowblocks#getting-started-macos-and-linux";

/** What someone wants to do at an address, and where that is once they are connected. */
const ways = {
  create: {
    title: "Create a workspace",
    text: "For your team, or only for you.",
    path: "/create",
  },
  join: {
    title: "Join a workspace",
    text: "You were sent an invitation link.",
    path: "/join",
  },
  open: {
    title: "Sign in",
    text: "You already have an account.",
    path: "/",
  },
};
type Way = keyof typeof ways;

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
          replaced: () => askAgain(cache),
        });
        session = { client, cache };
        sessions.set(connection.id, session);
      }
      return session;
    }
    function open(connection: Connection, { path = "/", state, invitation }: Destination = {}) {
      if (on && on.id !== connection.id && known.some((c) => c.id === on!.id))
        leave(on, sessionOf(on));
      enter(connection);
      // An invitation or a page of the previous instance means nothing at the next one.
      hold(invitation);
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
            hold(undefined);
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
      if (first) open(first, { path: pathname + search, invitation: heldInvitation() });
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
      async join(invitation: Invitation) {
        const to = { path: "/join", invitation };
        const own = known.find((c) => c.instance === invitation.instance);
        if (own) return () => open(own, to);
        // Only the address goes to the host. The page there compares the instance first.
        const chosen = await host.connect(invitation.address ?? "");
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
            : `${hostOf(connection)} is forgotten. It could not be told, so your session there may still be open. To end it, sign in there in your browser and sign it out under Active sessions.`,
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
        way="open"
        back={list}
      />
    );
  return (
    <DesktopContext value={context}>
      {shown && visit ? (
        <Fragment key={visit.key}>{show(visit.router, app.sessionOf(shown).cache)}</Fragment>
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

type App = Pick<Desktop, "open" | "join" | "sessionOf"> & {
  arrive: (connection: Connection, to?: Destination) => Promise<void>;
};
type ConnectProps = {
  connections: Connection[];
  app: App;
  /** Missing for whoever has no connection to go back to. */
  back: (() => void) | undefined;
  /** What became of the last one, if that was the only one. */
  notice: string;
};

/** Says first what someone wants, then where. */
function Connect({ back, notice, ...props }: ConnectProps) {
  const [way, setWay] = useState<Way>();
  const [last, setLast] = useState<Way>();
  if (way)
    return (
      <Address
        {...{ way, ...props }}
        back={() => {
          setLast(way);
          setWay(undefined);
        }}
      />
    );
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1
            id="status-title"
            ref={continueHere}
            tabIndex={-1}
            className="type-title text-xl outline-none"
          >
            {back ? "Connect another Snowblocks" : "Welcome to Snowblocks"}
          </h1>
          <p className="text-pretty text-text-2">
            {back
              ? "It gets its own place in this app. Neither one learns of the other."
              : "What do you want to do?"}
          </p>
        </header>
      }
    >
      <p role="status" className="text-pretty wrap-anywhere empty:hidden">
        {notice}
      </p>
      <div className="surface-card flex flex-col divide-y divide-hair overflow-hidden rounded-xl">
        {(Object.keys(ways) as Way[]).map((name) => (
          <button
            key={name}
            ref={name === last ? focusHere : undefined}
            type="button"
            className="flex min-h-14 items-center gap-3 px-4 py-3 text-left hover:bg-(--wash-hover) focus-visible:-outline-offset-2"
            onClick={() => setWay(name)}
          >
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="font-medium">{ways[name].title}</span>
              <span className="text-text-2">{ways[name].text}</span>
            </span>
            <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
          </button>
        ))}
      </div>
      {back && (
        <Button variant="ghost" className="self-start max-sm:h-11" onClick={back}>
          Back
        </Button>
      )}
    </StatusPanel>
  );
}

function focusHere(element: HTMLElement | null) {
  element?.focus();
}

/** Asks where Snowblocks runs, or for the invitation link that says so. */
export function Address({
  way,
  moved,
  connections,
  app,
  back,
}: Pick<ConnectProps, "connections" | "app"> & {
  way: Way;
  /** The connection that gets another address. */
  moved?: Connection;
  back: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [failure, setFailure] = useState("");
  /** An installation that this device knows says that it is at this address now. */
  const [found, setFound] = useState<{ connection: Connection; address: string }>();
  const joining = way === "join";
  // Whoever went back does not want to be taken anywhere by a late answer.
  const whileShown = useWhileShown();

  /** Everything here can fail like `host.connect`. */
  async function run(work: () => Promise<(() => unknown) | void>, linked = false) {
    setPending(true);
    setFailure("");
    try {
      const next = await work();
      whileShown(() => void next?.());
    } catch (error) {
      setFailure(describeConnection(error, linked));
      input.current?.focus();
    }
    setPending(false);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const text = input.current?.value ?? "";
    // Someone may paste a whole invitation where only its address is asked for.
    const invitation = readLink(text);
    const address = invitation?.address;
    if (joining && !address) {
      setFailure(
        "This isn’t a whole invitation link. It starts with an address and ends with /join# and a long code.",
      );
      input.current?.select();
      return;
    }
    if (invitation && address) return run(() => app.join(invitation), true);
    const place = moved ? undefined : readPlace(text);
    const known = place && connections.find((c) => c.instance === place.instance);
    if (known) return app.open(known, place);
    await run(async () => {
      const chosen = await host.connect(place?.address ?? text, moved?.id);
      if (chosen.result === "known") return () => setFound(chosen);
      const to = place ?? { path: moved ? "/" : ways[way].path };
      return () => app.arrive(chosen.connection, to);
    });
  }

  if (found) {
    const { connection, address } = found;
    const [before, now] = [hostOf(connection), new URL(address).host];
    return (
      <StatusPanel
        header={
          <header className="flex flex-col gap-1">
            <h1
              id="status-title"
              ref={continueHere}
              tabIndex={-1}
              className="type-title text-xl outline-none"
            >
              You already use this Snowblocks
            </h1>
            <p className="text-pretty wrap-anywhere text-text-2">
              {now} says that it is the one you know at {before}. If it moved, use the new address
              and sign in there again. If you didn’t expect this, keep the one you have.
            </p>
          </header>
        }
      >
        <Losing cache={app.sessionOf(connection).cache} />
        {failure && (
          <p role="alert" className="text-pretty text-destructive">
            {failure}
          </p>
        )}
        <Button className="max-sm:h-11" onClick={() => app.open(connection)}>
          <span className="truncate">Keep {before}</span>
        </Button>
        <Button
          variant="outline"
          className="max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
          onClick={() =>
            void run(async () => {
              const chosen = await host.connect(address, connection.id);
              return () => app.arrive(chosen.connection);
            })
          }
        >
          <span className="truncate">{pending ? "Connecting…" : `Use ${now} from now on`}</span>
        </Button>
        <Button variant="ghost" className="max-sm:h-11" disabled={pending} onClick={back}>
          Back
        </Button>
      </StatusPanel>
    );
  }
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl wrap-anywhere">
            {moved ? `New address for ${hostOf(moved)}` : ways[way].title}
          </h1>
          <p className="text-pretty text-text-2">
            {moved
              ? "Enter where this Snowblocks is now. You sign in there again, and your tabs stay."
              : joining
                ? "Paste the link you were sent. It says where your team’s Snowblocks is."
                : way === "create"
                  ? "Snowblocks runs on a computer you choose. Enter its address."
                  : "Enter the address of the instance you want to use."}
          </p>
          {moved && <Losing cache={app.sessionOf(moved).cache} />}
        </header>
      }
    >
      {way === "create" && (
        <dl className="flex flex-col gap-3">
          {[
            [
              "For a team",
              "Use a computer that is always on, such as a server. Everyone opens it at the same https:// address.",
            ],
            [
              "Only for you",
              "This computer is enough. It works while this computer is on, and nobody else can open it.",
            ],
          ].map(([term, text]) => (
            <div key={term}>
              <dt className="font-medium">{term}</dt>
              <dd className="text-pretty text-text-2">{text}</dd>
            </div>
          ))}
        </dl>
      )}
      <form
        noValidate
        className="surface-card flex flex-col gap-4 rounded-xl p-4"
        onSubmit={(event) => void submit(event)}
      >
        <label className="flex flex-col gap-1.5 font-medium">
          {joining ? "Invitation link" : "Instance address"}
          <Input
            ref={input}
            name="address"
            autoFocus
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            defaultValue={moved?.address ?? (joining || connections.length ? "" : usual)}
            placeholder={joining ? "https://…/join#…" : "https://…"}
            readOnly={pending}
            aria-invalid={!!failure}
            aria-describedby="address-hint"
            className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
          />
        </label>
        <p id="address-hint" className="-mt-2 text-pretty text-text-2">
          {failure ? (
            <span role="alert" className="text-destructive">
              {failure}
            </span>
          ) : joining ? (
            "No account yet? Open the link in your browser first, and create it there."
          ) : way === "create" ? (
            `On this computer it is usually ${usual}.`
          ) : (
            "An instance on this computer is available while the computer is on. One on a server is always available."
          )}
        </p>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="ghost"
            className="max-sm:h-11"
            disabled={pending}
            onClick={back}
          >
            Back
          </Button>
          <Button
            type="submit"
            className="flex-1 max-sm:h-11"
            disabled={pending}
            focusableWhenDisabled
          >
            {pending ? "Connecting…" : "Connect"}
          </Button>
        </div>
      </form>
      {!joining && !moved && (
        <p className="text-text-2">
          No instance yet?{" "}
          <OutsideLink className="text-foreground underline" href={guide}>
            Read the setup guide
          </OutsideLink>
        </p>
      )}
    </StatusPanel>
  );
}
