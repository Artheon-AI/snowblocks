import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { invoke } from "@tauri-apps/api/core";
import { createContext, use } from "react";

import type { Invitation } from "./invitation";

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
  connection: () => invoke<{ address: string | null }>("connection"),
  connect: (address: string) => invoke<string>("connect", { address }),
  openInstance: () => invoke<void>("open_instance"),
  openPage: (url: string) => invoke<void>("open_page", { url }),
  begin: (instance: string) => invoke<{ id: string; check: string }>("begin_sign_in", { instance }),
  reopen: (id: string) => invoke<void>("reopen_sign_in", { id }),
  cancel: (id: string) => invoke<void>("cancel_sign_in", { id }),
  finish: (id: string) => invoke<Outcome>("finish_sign_in", { id }),
};

export function desktopPlatform() {
  return globalThis.__SNOWBLOCKS_DESKTOP__;
}

export function createDesktopClient(address: string): SnowblocksApiClient {
  return createClientWith(address, async (request) => {
    request.signal.throwIfAborted();
    const url = new URL(request.url);
    const body = request.method === "GET" ? null : await request.text();
    const interrupted = new Promise<never>((_, reject) => {
      request.signal.addEventListener("abort", () => reject(request.signal.reason), { once: true });
    });
    const reply = await Promise.race([
      invoke<Reply>("request", {
        address,
        method: request.method,
        path: url.pathname,
        body,
      }),
      interrupted,
    ]);
    const headers = new Headers();
    if (reply.content_type) headers.set("content-type", reply.content_type);
    if (reply.request_id) headers.set("x-request-id", reply.request_id);
    return new Response(reply.status === 204 ? null : reply.body, {
      status: reply.status,
      headers,
    });
  });
}

type Desktop = {
  address: string;
  /** Let the person choose another address. */
  change: () => void;
  /** Connect to where an invitation leads, and show it there. Fails like `host.connect`. */
  join: (invitation: Invitation & { address: string }) => Promise<void>;
};
export const DesktopContext = createContext<Desktop | null>(null);
export const useDesktop = () => use(DesktopContext);

/** The instance this client uses, whose address is not this page's own on desktop. */
export function useInstanceHost() {
  const desktop = useDesktop();
  return desktop ? new URL(desktop.address).host : window.location.host;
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
    default:
      return "Could not reach this address. Check that the instance is running, then try again.";
  }
}
