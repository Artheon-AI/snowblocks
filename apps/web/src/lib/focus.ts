/**
 * What had the keyboard is gone, so it continues from here. A page that nobody
 * has used yet keeps the browser's own start.
 */
export function continueHere(element: HTMLElement | null) {
  if (document.activeElement === document.body && navigator.userActivation?.hasBeenActive !== false)
    element?.focus();
}

/** Safari leaves a clicked button without focus, so nothing could return to it. */
export function focusClicked({ target, detail }: { target: EventTarget; detail: number }) {
  // Enter in a field also clicks the submit button, with no pointer to count.
  if (!detail || !(target instanceof Element)) return;
  const button = target.closest<HTMLElement>("button:not([role=option], [aria-haspopup])");
  if (button !== document.activeElement) button?.focus();
}
