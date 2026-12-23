import { useEffect } from "react";

type Shortcuts = {
  /** While a window is open the keys are for that. */
  off: boolean;
  search: () => void;
  settings: () => void;
  step: (way: "back" | "forward") => void;
  home: () => void;
  /** The page is wide enough again for what a phone keeps in a drawer. */
  widened: () => void;
};
/** The keys that work anywhere in a workspace, see the page about them in Help. */
export function useShortcuts({ off, search, settings, step, home, widened }: Shortcuts) {
  useEffect(() => {
    let prefix = 0;
    function keydown(event: KeyboardEvent) {
      if (
        off ||
        event.defaultPrevented ||
        event.isComposing ||
        document.querySelector('[role="menu"], [role="alertdialog"]') ||
        event.target instanceof HTMLInputElement
      )
        return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key === "k") search();
        else if (key === ",") settings();
        else if (key === "[" || key === "]") step(key === "[" ? "back" : "forward");
        else return;
        event.preventDefault();
      } else if (key === "h" && Date.now() - prefix < 1000) home();
      prefix = key === "g" ? Date.now() : 0;
    }
    const desktop = matchMedia("(min-width:40rem)");
    function resize() {
      if (desktop.matches) widened();
    }
    desktop.addEventListener("change", resize);
    window.addEventListener("keydown", keydown);
    return () => {
      desktop.removeEventListener("change", resize);
      window.removeEventListener("keydown", keydown);
    };
  });
}
