import type { components } from "@snowblocks/api-client";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { read, subscribe, write } from "./browser-store";

export const looks = ["default", "compact"] as const;
export type Look = (typeof looks)[number];

/**
 * How much this account fits on the screen of this device, in every workspace. The styles
 * read it from the page, and it lasts while the caller is on screen.
 */
export function useLook({ instance_id, account_id }: components["schemas"]["AccountContext"]) {
  const key = `snowblocks:look:${instance_id}:${account_id}`;
  const saved = useSyncExternalStore(subscribe, () => read("localStorage", key));
  const now = looks.find((look) => look === saved) ?? "default";
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset["look"] = now;
    return () => {
      delete dataset["look"];
    };
  }, [now]);
  return { now, set: (look: Look) => write("localStorage", key, look) };
}
