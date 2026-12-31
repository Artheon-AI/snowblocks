import { useEffect, useEffectEvent, type RefObject } from "react";

import { isFree } from "@/lib/focus";

import { hasWindow, isElsewhere, isTyping, isUnder, isUndoKey } from "@/lib/keys";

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
    if (!undo || !isUndoKey(event) || event.defaultPrevented || isElsewhere(event, true)) return;
    event.preventDefault();
    // Whoever holds it down takes back one thing.
    if (!event.repeat) undo();
  });
}
/** The same in a window with settings, as long as no other one is over it. */
export function useUndoKeyIn(
  window: RefObject<HTMLElement | null>,
  undo: (() => void) | undefined,
) {
  useKeydown((event) => {
    const { target } = event;
    const own = window.current?.closest('[role="dialog"]');
    const isHere = own && (target === document.body || own.contains(target as Node));
    if (!undo || !isHere || !isUndoKey(event) || event.defaultPrevented) return;
    if (isUnder(own) || isTyping(event)) return;
    event.preventDefault();
    if (!event.repeat) undo();
  });
}

/** Whoever holds one of these down goes on and on. Any other key does its work once. */
const goesOn = (key: string) => key.startsWith("Arrow") || key === "j" || key === "k";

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
    if (!event.repeat || goesOn(event.key)) act();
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
