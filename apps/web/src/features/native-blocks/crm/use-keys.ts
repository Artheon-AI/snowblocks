import { useEffect, useEffectEvent } from "react";

import { isFree } from "@/lib/focus";

import { hasWindow, isElsewhere } from "@/lib/keys";

/** Hear a key wherever the keyboard is. */
function useKeydown(heard: (event: KeyboardEvent) => void) {
  const onKey = useEffectEvent(heard);
  useEffect(() => {
    const listen = (event: KeyboardEvent) => onKey(event);
    window.addEventListener("keydown", listen);
    return () => window.removeEventListener("keydown", listen);
  }, []);
}

/** ⌘Z, or Ctrl and Z, also in the peek. In a text that somebody types it belongs to the browser. */
export function useUndoKey(undo: (() => void) | undefined) {
  useKeydown((event) => {
    const { key, metaKey, ctrlKey, altKey, shiftKey, repeat } = event;
    const isUndo = key.toLowerCase() === "z" && metaKey !== ctrlKey && !altKey && !shiftKey;
    if (!undo || !isUndo || event.defaultPrevented || isElsewhere(event, true)) return;
    event.preventDefault();
    // Whoever holds it down takes back one thing.
    if (!repeat) undo();
  });
}

/**
 * Keys that do something on a page of the CRM, while nobody types and no window is open. An arrow is
 * only for the record in the peek, and elsewhere it goes through a table or scrolls.
 */
export function useKeys(
  acts: Record<string, (() => void) | undefined>,
  /** They are about the record in the peek, which can be a window itself. */
  isInPeek = false,
) {
  useKeydown((event) => {
    const act = acts[event.key.toLowerCase()];
    const isTaken =
      event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || event.isComposing;
    if (!act || isTaken || isElsewhere(event, isInPeek)) return;
    if (
      event.key.startsWith("Arrow") &&
      !isFree() &&
      !document.activeElement?.closest("[data-peek]")
    )
      return;
    event.preventDefault();
    act();
  });
}

/** Escape leads from the page of a record back to where somebody opened it. */
export function useLeaveKey(leave: (() => void) | undefined) {
  useKeydown((event) => {
    if (event.key !== "Escape" || event.defaultPrevented || event.isComposing) return;
    if (!leave || isElsewhere(event)) return;
    event.preventDefault();
    // A tab of the app can have the keyboard, and they go on in the list.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    leave();
  });
}

/** ⌘F searches here. In the search itself it marks what is there, to type something else. */
export function useFind(find: () => void) {
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    const isFind = event.key.toLowerCase() === "f" && (event.metaKey || event.ctrlKey);
    if (!isFind || event.shiftKey || event.altKey || event.defaultPrevented) return;
    const at = event.target instanceof Element ? event.target : document.body;
    // The list of a cell closes when the keyboard leaves it.
    const isBlocked = hasWindow() && !at.closest("[data-editor]");
    if (isBlocked) return;
    event.preventDefault();
    find();
  });
  useEffect(() => {
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}
