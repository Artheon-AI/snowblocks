import { useSyncExternalStore } from "react";

import { readSecret, type Invitation } from "@/lib/invitation";

/**
 * A link to set a new password is `https://…/reset#INSTANCE.SECRET`, and is treated like an
 * invitation: taken out of the address at once, and only in the memory of this page.
 */
type Held = Invitation | "broken" | "done" | undefined;
let held: Held;
const listeners = new Set<() => void>();

/** `done` once a link was used here, so that the page can say so after it checked again. */
export function holdReset(link: Held) {
  held = link;
  for (const changed of listeners) changed();
}
function subscribe(changed: () => void) {
  listeners.add(changed);
  return () => listeners.delete(changed);
}
export const useHeldReset = () => useSyncExternalStore(subscribe, () => held);

function take() {
  const { pathname, hash, href } = window.location;
  if (pathname !== "/reset" || !hash) return;
  history.replaceState(history.state, "", pathname);
  holdReset(readSecret("/reset", href) ?? "broken");
}
export function takeResetLinks() {
  take();
  window.addEventListener("hashchange", take);
  window.addEventListener("pagehide", () => holdReset(undefined));
}
