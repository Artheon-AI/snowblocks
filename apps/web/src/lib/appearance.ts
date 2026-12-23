import type { components } from "@snowblocks/api-client";
import { useLayoutEffect, useSyncExternalStore } from "react";

import { read, subscribe, write } from "./browser-store";

type Actor = components["schemas"]["AccountContext"];

/** What this account chose on this device, in every workspace. The first option is the default. */
function useChosen<Option extends string>(
  name: string,
  options: readonly [Option, ...Option[]],
  { instance_id, account_id }: Actor,
) {
  const key = `snowblocks:${name}:${instance_id}:${account_id}`;
  const saved = useSyncExternalStore(subscribe, () => read("localStorage", key));
  return {
    options,
    now: options.find((option) => option === saved) ?? options[0],
    set: (option: Option) => write("localStorage", key, option),
  };
}

/** The page keeps the last one, and starts with it before anyone knows who is there. */
export function useTheme(actor: Actor) {
  const theme = useChosen("theme", ["system", "light", "dark"], actor);
  const { now } = theme;
  useLayoutEffect(() => {
    // `public/theme.js` reads it.
    write("localStorage", "snowblocks:theme", now);
    const { dataset } = document.documentElement;
    if (now === "system") delete dataset["theme"];
    else dataset["theme"] = now;
  }, [now]);
  return theme;
}

/** How much fits on the screen. The styles read it while the caller is there. */
export function useLook(actor: Actor) {
  const look = useChosen("look", ["default", "compact"], actor);
  const { now } = look;
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset["look"] = now;
    return () => {
      delete dataset["look"];
    };
  }, [now]);
  return look;
}
