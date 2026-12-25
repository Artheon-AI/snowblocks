import { useSyncExternalStore } from "react";

import { readSecret, secretPages, type Invitation, type SecretPage } from "./invitation";

/**
 * Remembers one link with a secret while someone decides about it, on the page that shows it. It
 * is only in the memory of this page, and is taken out of the address before anything else can
 * see it there.
 */
function holder<Extra extends string = never>(page: SecretPage) {
  type Held = Invitation | "broken" | Extra | undefined;
  let held: Held;
  const listeners = new Set<() => void>();
  const current = () => held;
  function hold(link: Held) {
    held = link;
    for (const changed of listeners) changed();
  }
  function subscribe(changed: () => void) {
    listeners.add(changed);
    return () => listeners.delete(changed);
  }
  function take() {
    const { pathname, hash, href } = window.location;
    if (pathname !== page || !hash) return;
    history.replaceState(history.state, "", pathname);
    hold(readSecret(page, href) ?? "broken");
  }
  return {
    hold,
    /** What a page starts with. One that is incomplete is explained there. */
    current,
    useHeld: () => useSyncExternalStore(subscribe, current),
    /** Also notices a second link that is opened in the same tab, which loads no new page. */
    watch() {
      take();
      window.addEventListener("hashchange", take);
      // A browser may keep the whole page for its Back button.
      window.addEventListener("pagehide", () => hold(undefined));
    },
  };
}

export const invitations = holder("/join");
/** `done` once a link was used here, so that the page can say so after it checked again. */
export const resets = holder<"done">("/reset");
export const setups = holder("/setup");
const holders = { "/join": invitations, "/reset": resets, "/setup": setups };

export function watchLinks() {
  for (const page of secretPages) holders[page].watch();
}

/** A link on its way to the page it is for. */
export type Carried = { page: SecretPage; link: Invitation | "broken" };

/** The one that the address of this window had. */
export function carriedTo(path: string): Carried | undefined {
  const page = secretPages.find((page) => page === path);
  const link = page && holders[page].current();
  return page && link && link !== "done" ? { page, link } : undefined;
}

/** Keep this one, and let go of every other. Links of one instance mean nothing at the next. */
export function holdOnly(carried?: Carried) {
  for (const page of secretPages)
    holders[page].hold(carried?.page === page ? carried.link : undefined);
}
