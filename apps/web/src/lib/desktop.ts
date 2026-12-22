import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { invoke } from "@tauri-apps/api/core";
import type { QueryClient } from "@tanstack/react-query";
import { createContext, use } from "react";

import type { Invitation } from "./invitation";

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
type Outcome = "connected" | "denied" | "cancelled" | "expired" | "failed" | "storage";
type Reply = {
  status: number;
  content_type: string | null;
  request_id?: string | null;
  body: string;
};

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
  begin: (connection: string) =>
    invoke<{ id: string; check: string }>("begin_sign_in", { connection }),
  reopen: (id: string) => invoke<void>("reopen_sign_in", { id }),
  cancel: (id: string) => invoke<void>("cancel_sign_in", { id }),
  finish: (id: string) => invoke<Outcome>("finish_sign_in", { id }),
};

export function desktopPlatform() {
  return globalThis.__SNOWBLOCKS_DESKTOP__;
}

/** Asks one instance and never another, whatever the page shows by the time it answers. */
export function createDesktopClient(
  { id, address }: Connection,
  heard: {
    /** The host does not have this connection any more. */
    gone: () => void;
    /** Another installation answers at its address, and was asked for nothing else. */
    replaced: () => void;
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
      if (error === "replaced") heard.replaced();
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
  /** The only one that may be on that page. Any other is dropped on the way. */
  invitation?: Invitation | "broken" | undefined;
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
   * Find where an invitation leads, and return the way there for whoever still wants it.
   * Fails like `host.connect`.
   */
  join: (invitation: Invitation) => Promise<() => void>;
  /** Note which installation this connection is for, if that is still open. */
  settle: (connection: Connection, instance: string) => Promise<Connection>;
  /** Use another installation at the same address. It starts with nothing. */
  replace: (connection: Connection, instance: string) => Promise<void>;
};
export const DesktopContext = createContext<Desktop | null>(null);
export const useDesktop = () => use(DesktopContext);

/** What people call an instance: where it is. A name of its own could claim to be another one. */
export const hostOf = ({ address }: Pick<Connection, "address">) => new URL(address).host;

/** The instance this client uses, whose address is not this page's own on desktop. */
export function useInstanceHost() {
  const desktop = useDesktop();
  return desktop?.connection ? hostOf(desktop.connection) : window.location.host;
}

/** Why the app could not connect to an address, which someone typed or a link had. */
export function describeConnection(error: unknown, linked = false) {
  switch (error) {
    case "invalid_address":
      if (linked) return "This app can’t use the address in this link. Ask for a new one.";
      return "Enter only the address, such as https://snowblocks.example.com or 127.0.0.1:3001.";
    case "insecure_address":
      return "Use an https:// address. Only an instance on this computer can use http://.";
    case "not_snowblocks":
      return "Something else answered at this address. Check the address and port.";
    case "not_ready":
      return "Snowblocks is there, but it isn’t ready yet. Try again in a moment.";
    case "replaced":
      return linked
        ? "Another Snowblocks than the one that made this link answers there. Ask for a new link."
        : "Another Snowblocks answers at this address. Nothing was sent. Check the address, or connect to it as a new one.";
    case "moved":
      return "This connection was changed or forgotten meanwhile. Go back and try again.";
    case "known":
      return "This app already has a connection to this Snowblocks. Open it under Connections.";
    case "storage":
      return "Could not change the system keychain or the settings of this app. Unlock the keychain, then try again.";
    default:
      return "Could not reach this address. Check that the instance is running, then try again.";
  }
}
