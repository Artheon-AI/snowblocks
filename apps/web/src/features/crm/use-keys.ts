import { useEffect, useEffectEvent } from "react";

/** What takes the keyboard for itself. A message does not, and neither does a tab that just opens. */
const windows =
  '[inert]:not([role="tabpanel"]), [role="menu"], [role="dialog"]:not([aria-modal="false"])';

/** Whether a key belongs to what somebody types in, or to a window that is open. */
const isElsewhere = ({ target }: KeyboardEvent) =>
  !!document.querySelector(windows) ||
  (target instanceof HTMLElement &&
    !!target.closest("input, textarea, [contenteditable], [role=listbox]"));

/** Hear a key wherever the keyboard is. */
function useKeydown(heard: (event: KeyboardEvent) => void) {
  const onKey = useEffectEvent(heard);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

/** ⌘Z, or Ctrl and Z. In a text that somebody types it belongs to the browser. */
export function useUndoKey(undo: (() => void) | undefined) {
  useKeydown((event) => {
    const { key, metaKey, ctrlKey, altKey, shiftKey, repeat } = event;
    const isUndo = key.toLowerCase() === "z" && metaKey !== ctrlKey && !altKey && !shiftKey;
    if (!undo || !isUndo || event.defaultPrevented || isElsewhere(event)) return;
    event.preventDefault();
    // Whoever holds it down takes back one thing.
    if (!repeat) undo();
  });
}

/** Letters that do something on a page of the CRM, while nobody types and no window is open. */
export function useKeys(acts: Record<string, (() => void) | undefined>) {
  useKeydown((event) => {
    const act = acts[event.key.toLowerCase()];
    const isTaken =
      event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (!act || isTaken || isElsewhere(event)) return;
    event.preventDefault();
    act();
  });
}
