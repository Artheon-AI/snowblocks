import { useEffect, useEffectEvent } from "react";

/** What takes the keyboard for itself. A message does not, nor a tab that just opens or a list that is read again. */
const windows =
  '[inert]:not([role="tabpanel"], #sheet [inert]), [role="menu"], [role="dialog"]:not([aria-modal="false"])';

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

/** ⌘F searches here. In the search itself it is the one of the browser. */
export function useFind(find: () => void) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const isFind = event.key.toLowerCase() === "f" && (event.metaKey || event.ctrlKey);
    if (!isFind || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const at = event.target instanceof Element ? event.target : document.body;
    // The list of a cell closes when the keyboard leaves it.
    const isBlocked = document.querySelector(windows) && !at.closest("[data-editor]");
    if (isBlocked || at.closest("[role=searchbox]")) return;
    event.preventDefault();
    find();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
