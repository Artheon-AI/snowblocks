import { useEffect } from "react";

type Shortcuts = {
  /** While a window is open the keys are for that. Nothing is for a workspace being left. */
  off: boolean;
  search: () => void;
  settings: () => void;
  step: (way: "back" | "forward") => void;
  home: () => void;
};
/** The keys that work anywhere in a workspace, see the page about them in Help. */
export function useShortcuts({ off, search, settings, step, home }: Shortcuts) {
  useEffect(() => {
    let prefix = 0;
    function keydown(event: KeyboardEvent) {
      if (
        off ||
        event.defaultPrevented ||
        event.isComposing ||
        // A list that is read again holds still, and the page around it does not.
        document.querySelector(
          '[inert]:not(#sheet [inert]), [role="menu"], [role="alertdialog"]',
        ) ||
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
    window.addEventListener("keydown", keydown);
    return () => window.removeEventListener("keydown", keydown);
  });
}
