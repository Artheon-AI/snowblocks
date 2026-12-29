import { useRef, useState, type RefObject } from "react";

import type { WindowName } from "./window-frame";

/**
 * Which window lies over the page. There is one at a time: a window opened from another one takes
 * its place. Settings come back once that is closed.
 */
export function useWindows(sheet: RefObject<HTMLElement | null>) {
  /** The button that opens the menu of a phone. */
  const menu = useRef<HTMLButtonElement>(null);
  const [windowName, setWindow] = useState<WindowName>("menu");
  const [visible, setVisible] = useState(false);
  const [fromSettings, setFromSettings] = useState(false);
  const opener = useRef<Element>(null);
  /** The control in Settings that opened a window, by its ID, because Settings are drawn again. */
  const inSettings = useRef<string>(undefined);

  function open(name: WindowName) {
    const from = visible && windowName === "settings" && name !== "settings";
    inSettings.current = from ? (document.activeElement?.id ?? "") : undefined;
    setFromSettings(from);
    setWindow(name);
    setVisible(true);
  }
  function hide() {
    if (fromSettings) setWindow("settings");
    else setVisible(false);
    setFromSettings(false);
  }
  /** Note what to return to. A window opened from another one replaces it. */
  function openedBy(control: Element | null) {
    // The line of a menu goes away with it, and the button of the menu stays.
    const from = control?.closest("[role=menu]")?.getAttribute("aria-labelledby");
    const button = from ? document.getElementById(from) : null;
    if (!visible) opener.current = button ?? control;
    // On a phone the button is in the menu, which goes away.
    else if (windowName === "menu") opener.current = menu.current;
  }
  /** Where someone was in Settings. Another window, or someone else, may have removed that. */
  const backInSettings = () =>
    document.getElementById(inSettings.current ?? "") ?? document.getElementById("blocks");
  /**
   * Return to the button that opened a window, or to the page once that is gone.
   * Someone quick may already be using another control, which then keeps the keyboard.
   */
  function finalFocus() {
    if (fromSettings) return backInSettings() ?? false;
    const now = document.activeElement;
    if (now && now !== document.body && !now.closest('[role="dialog"], [role="alertdialog"]'))
      return false;
    const from = opener.current;
    return from instanceof HTMLElement && from.isConnected && from !== document.body
      ? from
      : sheet.current;
  }
  return {
    /** Whether Settings come back when this window closes. */
    fromSettings,
    ...{ menu, windowName, visible, open, hide, openedBy, finalFocus },
    /** What gets the keyboard once Settings are open. */
    settingsFocus: () => (inSettings.current === undefined ? true : (backInSettings() ?? true)),
  };
}
