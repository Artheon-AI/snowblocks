import { useSyncExternalStore } from "react";

/**
 * An invitation link is `https://…/join#INSTANCE.SECRET`. A browser keeps what follows
 * `#` to itself, so the secret reaches no server, proxy, log or link preview by being
 * opened. The instance is there too, so that a page on another one can say so without
 * sending the secret anywhere.
 *
 * The secret is only in the memory of this page. It is taken out of the address at once,
 * and never goes into storage, the title or a query key. A reload therefore asks for the
 * link again, which whoever got it still has.
 */
export type Invitation = {
  instance: string;
  secret: string;
  /**
   * Where the link leads, without anything after it. Whoever wrote the link chose it, so the
   * secret goes there only once the instance there says that it is the one above.
   */
  address: string | undefined;
  /** Tells one that was opened later from this one, without naming the secret. */
  id: number;
};
let count = 0;

/**
 * The invitation in an address or in a message that someone pasted. The code has a fixed
 * length, so whatever follows is left out: a full stop, a bracket, or the name under a
 * message, when the line break between them got lost on the way.
 */
export const readLink = (text: string) => readSecret("/join", text);

/** The same for any page that a link with a secret leads to. */
export function readSecret(page: "/join" | "/reset", text: string): Invitation | undefined {
  const shape = new RegExp(
    `(https?://[^\\s/?#]+)?${page}#([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\\.([0-9a-f]{32})`,
    "i",
  );
  const [, address, instance, secret] = shape.exec(text) ?? [];
  if (!instance || !secret) return undefined;
  return {
    ...{
      instance: instance.toLowerCase(),
      secret: secret.toLowerCase(),
      id: ++count,
    },
    address: originOf(address),
  };
}

/** A link to a workspace, as someone copies it from a browser. */
export function readPlace(text: string) {
  const url = URL.parse(text.trim());
  const [, instance] =
    /^\/instances\/([0-9a-f-]{36})\/workspaces\//.exec(url?.pathname ?? "") ?? [];
  return url && instance
    ? { instance, address: url.origin, path: url.pathname + url.search }
    : undefined;
}

/** Leaves out a name before an @, which can look like the address. */
function originOf(address = "") {
  try {
    return new URL(address).origin;
  } catch {
    return undefined;
  }
}

export const linkTo = (address: string, instance: string, secret: string) =>
  `${address}#${instance}.${secret}`;

/** 128 random bits. Unlike `crypto.subtle` this also works without HTTPS. */
export const drawSecret = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");

let held: Invitation | "broken" | undefined;
const listeners = new Set<() => void>();

/** Remember one invitation while someone decides about it, on the page that shows it. */
export function hold(invitation: typeof held) {
  held = invitation;
  for (const changed of listeners) changed();
}

/** What a page starts with. One that is incomplete is explained there again. */
export const heldInvitation = () => held;

function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => listeners.delete(changed);
}
export const useHeldInvitation = () => useSyncExternalStore(subscribe, () => held);

/** Take the invitation out of the address, before anything else can see it there. */
function take() {
  const { pathname, hash, href } = window.location;
  if (pathname !== "/join" || !hash) return;
  history.replaceState(history.state, "", pathname);
  hold(readLink(href) ?? "broken");
}

/** Also notices a second link that is opened in the same tab, which loads no new page. */
export function takeInvitations() {
  take();
  window.addEventListener("hashchange", take);
  // A browser may keep the whole page for its Back button.
  window.addEventListener("pagehide", () => hold(undefined));
}
