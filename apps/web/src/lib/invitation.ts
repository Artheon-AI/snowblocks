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
  /** Tells one that was opened later from this one, without naming the secret. */
  id: number;
};
const shape = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.([0-9a-f]{32})$/;
let count = 0;

function read(fragment: string): Invitation | undefined {
  const [, instance, secret] = shape.exec(fragment.replace(/^#/, "").trim()) ?? [];
  return instance && secret ? { instance, secret, id: ++count } : undefined;
}

/** The invitation in a link that someone pasted, whatever is around it. */
export function readLink(text: string) {
  const fragment = /\/join#([0-9a-f.-]+)/i.exec(text)?.[1];
  return fragment === undefined ? undefined : read(fragment.toLowerCase());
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

/** Remember one invitation until it is accepted or given up. */
export function hold(invitation: typeof held) {
  held = invitation;
  for (const changed of listeners) changed();
}

function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => listeners.delete(changed);
}
export const useHeldInvitation = () => useSyncExternalStore(subscribe, () => held);

/** Take the invitation out of the address, before anything else can see it there. */
function take() {
  const { pathname, hash } = window.location;
  if (pathname !== "/join" || !hash) return;
  history.replaceState(history.state, "", pathname);
  hold(read(hash) ?? "broken");
}

/** Also notices a second link that is opened in the same tab, which loads no new page. */
export function takeInvitations() {
  take();
  window.addEventListener("hashchange", take);
}
