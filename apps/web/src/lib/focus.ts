import { useEffect, useLayoutEffect, useRef, type FocusEvent, type RefObject } from "react";

/**
 * What had the keyboard is gone, so it continues from here. A page that nobody
 * has used yet keeps the browser's own start.
 */
export function continueHere(element: HTMLElement | null) {
  if (document.activeElement === document.body && navigator.userActivation?.hasBeenActive !== false)
    element?.focus();
}

/**
 * Safari leaves a clicked button without focus, so nothing could return to it. A button with
 * `data-no-focus` leaves the keyboard where it is.
 */
export function focusClicked({ target, detail }: { target: EventTarget; detail: number }) {
  // Enter in a field also clicks the submit button, with no pointer to count.
  if (!detail || !(target instanceof Element)) return;
  const button = target.closest<HTMLElement>(
    "button:not([role=option], [aria-haspopup], [data-no-focus])",
  );
  if (button !== document.activeElement) button?.focus();
}

/** Hand on the keyboard before the part of the page that has it goes away. */
export function useHandOn(part: RefObject<HTMLElement | null>, leave: () => void) {
  const latest = useRef(leave);
  useEffect(() => {
    latest.current = leave;
  });
  useLayoutEffect(() => {
    const element = part.current;
    return () => {
      if (element?.contains(document.activeElement)) latest.current();
    };
  }, [part]);
}

/** Give the keyboard to `container` when the control that had it goes away. */
export function useHeldFocus(container: RefObject<HTMLElement | null>) {
  const last = useRef<Element>(null);
  useLayoutEffect(() => {
    if (last.current?.isConnected === false && document.activeElement === document.body)
      container.current?.focus();
  });
  return (event: FocusEvent) => {
    // Open menus are inside only for React. They return the keyboard themselves.
    if (event.currentTarget.contains(event.target)) last.current = event.target;
  };
}
