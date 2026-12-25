import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { invoke } from "@tauri-apps/api/core";
import type { QueryClient } from "@tanstack/react-query";
import { createContext, use } from "react";

import type { Carried } from "./held-link";
import type { Invitation, SecretPage } from "./invitation";
import { isOwn, type Machine, type Trouble } from "./machine";

/** One instance that this device knows. The host decides about it, the page only names it. */
export type Connection = {
  id: string;
  address: string;
  /** The installation it is for. Nothing else gets this device's session. */
  instance: string | null;
};
type Chosen =
  | { result: "connected"; connection: Connection }
  /** The installation there has a connection already, at another address. */
  | { result: "known"; connection: Connection; address: string };

// The native host owns the connection, the credential and every request. This
// webview only names an operation and shows the result.
type Reply = {
  status: number;
  content_type: string | null;
  request_id?: string | null;
  body: string;
};

/** How the app gets its newest version. */
export type AppUpdate =
  /** It is here, and the next start uses it. */
  | { state: "ready"; version: string }
  | { state: "current" }
  /** Somebody has to do it, with this command or from this page. */
  | { state: "by_hand"; command: string | null; page: string }
  | { state: "failed"; message: string };

export const host = {
  connections: () => invoke<{ connections: Connection[]; current: string | null }>("connections"),
  /** With `moved`, the address is where that connection's own installation is now. */
  connect: (address: string, moved?: string) =>
    invoke<Chosen>("connect", { address, moved: moved ?? null }),
  select: (connection: string) => invoke<void>("select_connection", { connection }),
  trust: (connection: string, instance: string) =>
    invoke<Connection>("trust_instance", { connection, instance }),
  /** `ended` says whether no session of this device is left there. */
  forget: (connection: string) => invoke<{ ended: boolean }>("forget_connection", { connection }),
  openInstance: (connection: string) => invoke<void>("open_instance", { connection }),
  openPage: (url: string) => invoke<void>("open_page", { url }),
  /** Looks for a newer version of the app now, and gets it. */
  getUpdate: () => invoke<AppUpdate>("get_update"),
  restartToUpdate: () => invoke<void>("restart_to_update"),
};

export function desktopPlatform() {
  return globalThis.__SNOWBLOCKS_DESKTOP__;
}

/** The host compares what both sides know before every request, and names the side to update. */
export type TooOldSide = "client_too_old" | "server_too_old";
/** The side that is too old, if that is why the host sent nothing. */
export function tooOld(error: unknown): TooOldSide | undefined {
  // The health check wraps what the host said.
  const why = error instanceof Error ? error.cause : error;
  return why === "client_too_old" || why === "server_too_old" ? why : undefined;
}

/** Asks one instance and never another, whatever the page shows by the time it answers. */
export function createDesktopClient(
  { id, address }: Connection,
  heard: {
    /** The host does not have this connection any more. */
    gone: () => void;
    /**
     * Another installation answers at its address, or one side is too old for the other.
     * It was asked for nothing else.
     */
    stopped: () => void;
    /** The server is too old for this one request, which was not sent. */
    lacking: () => void;
    /** Nobody answered. */
    silent: () => void;
  },
): SnowblocksApiClient {
  return createClientWith(address, async (request) => {
    request.signal.throwIfAborted();
    const url = new URL(request.url);
    const body = request.method === "GET" ? null : await request.text();
    const interrupted = new Promise<never>((_, reject) => {
      request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
    });
    const asked = invoke<Reply>("request", {
      connection: id,
      method: request.method,
      path: url.pathname,
      body,
    });
    asked.catch((error) => {
      if (error === "moved") heard.gone();
      if (error === "replaced" || tooOld(error)) heard.stopped();
      if (error === "needs_newer_server") heard.lacking();
      if (error === "unreachable") heard.silent();
    });
    const reply = await Promise.race([asked, interrupted]);
    const headers = new Headers();
    if (reply.content_type) headers.set("content-type", reply.content_type);
    if (reply.request_id) headers.set("x-request-id", reply.request_id);
    return new Response(reply.status === 204 ? null : reply.body, {
      status: reply.status,
      headers,
    });
  });
}

/** Where to go in an instance, with what the page there starts from. */
export type Destination = {
  path?: string;
  state?: object;
  /** The only one that comes along. Any other is dropped on the way. */
  carried?: Carried | undefined;
};
/** What this run of the app has of one instance. It stays while another one is on screen. */
export type Session = { client: SnowblocksApiClient; cache: QueryClient };
export type Desktop = {
  sessionOf: (connection: Connection) => Session;
  /** The instance on screen. Missing only on the page of connections, which shows them all. */
  connection?: Connection | undefined;
  /** All of them, in the order they were added. */
  connections: Connection[];
  open: (connection: Connection, to?: Destination) => void;
  /** Show all connections, to add, move or forget one. */
  manage: () => void;
  /**
   * Find where a link leads, and return the way there for whoever still wants it. Fails like
   * `host.connect`.
   */
  follow: (page: SecretPage, link: Invitation) => Promise<() => void>;
  /** Note which installation this connection is for, if that is still open. */
  settle: (connection: Connection, instance: string) => Promise<Connection>;
  /** Use another installation at the same address. It starts with nothing. */
  replace: (connection: Connection, instance: string) => Promise<void>;
  /** The server that this app set up on this machine, if there is one. */
  own: OwnServer;
};
/** All but `link` leave the page as the server is then, and fail with a `Trouble`. */
export type OwnServer = {
  machine: Machine;
  /** What went wrong the last time, until somebody tries something again. */
  failure: Trouble | undefined;
  start: () => Promise<void>;
  /** Put back what is missing, and start it. */
  repair: () => Promise<void>;
  stop: () => Promise<void>;
  startAtLogin: (start: boolean) => Promise<void>;
  /** Also forgets the connection. */
  remove: (data: boolean) => Promise<void>;
  /** Another link for the first account. */
  link: () => Promise<Invitation | undefined>;
};
export const DesktopContext = createContext<Desktop | null>(null);
export const useDesktop = () => use(DesktopContext);

const here = "This machine";
/** What people call an instance: where it is. A name of its own could claim to be another one. */
export const hostOf = ({ address }: Pick<Connection, "address">) =>
  isOwn(address) ? here : new URL(address).host;
/** The same inside a sentence. */
export const inText = (host: string) => (host === here ? "this machine" : host);

/** The address of the instance this client uses, which is not this page's own on desktop. */
export function useInstanceOrigin() {
  const desktop = useDesktop();
  return desktop?.connection ? new URL(desktop.connection.address).origin : window.location.origin;
}
/** What people call that instance. */
export function useInstanceHost() {
  const desktop = useDesktop();
  return desktop?.connection ? hostOf(desktop.connection) : window.location.host;
}

/** Why the app could not finish a request that begins a session, if the host said so. */
export function describeSend(error: unknown) {
  if (error === "storage")
    return "The app couldn’t keep you signed in. Unlock the system keychain, then try again.";
  if (error === "unreachable" || error === "unavailable")
    return "Could not reach Snowblocks. Check your connection and that it is running, then try again.";
  return undefined;
}

/** Why the app could not connect to an address, which someone typed or a link had. */
export function describeConnection(error: unknown, linked = false) {
  switch (error) {
    case "invalid_address":
      if (linked) return "This app can’t use the address in this link. Ask for a new one.";
      return "Enter only the address, such as https://snowblocks.example.com or 127.0.0.1:3001.";
    case "insecure_address":
      return "Use an https:// address. Only an instance on this machine can use http://.";
    case "not_snowblocks":
      return "Something else answered at this address. Check the address and port.";
    case "not_ready":
      return "Snowblocks is there, but it isn’t ready yet. Try again in a moment.";
    case "replaced":
      return linked
        ? "Another Snowblocks answers there now. Ask for a new link."
        : "Another Snowblocks answers at this address, so nothing was sent. Check it, or connect to it as a new one.";
    case "client_too_old":
      return "This app is too old for this instance. Update the app, then try again.";
    case "server_too_old":
      return "This instance is too old for this app. Ask an administrator of it to update it, then try again.";
    case "moved":
      return "This connection was changed or forgotten meanwhile. Go back and try again.";
    case "known":
      return "This app already has a connection to this Snowblocks. Open it under Connections.";
    case "storage":
      return "Could not save this on this machine. Unlock the system keychain, then try again.";
    default:
      return "Could not reach this address. Check that the instance is running, then try again.";
  }
}
