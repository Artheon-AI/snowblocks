import { useLayoutEffect } from "react";

/** The one they chose on this device. "system" is a choice too. */
export type Theme = "light" | "dark" | "system";

/** The page of a workspace knows best. Its address says enough for the way there. */
const chosen: { workspace?: Theme | undefined; address?: Theme | undefined } = {};

function apply() {
  const theme = chosen.workspace ?? chosen.address ?? "system";
  const { dataset } = document.documentElement;
  if (theme === "system") delete dataset["theme"];
  else dataset["theme"] = theme;
}

/** Use this theme while the caller is on screen. Whatever is left then decides. */
export function useTheme(from: keyof typeof chosen, theme: Theme | undefined) {
  useLayoutEffect(() => {
    chosen[from] = theme;
    apply();
    return () => {
      chosen[from] = undefined;
      apply();
    };
  }, [from, theme]);
}
