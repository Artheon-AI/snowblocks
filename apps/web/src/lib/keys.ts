/** The key that shortcuts use on this machine. */
export const modifier = () => (/^(Mac|iP)/.test(navigator.platform) ? "⌘" : "Ctrl");

/**
 * What is not to be used any more, such as a page that somebody leaves, so that no key is for it.
 * A tab that just opens, a list that is read again and the oldest of many messages hold still too,
 * and the page around them goes on.
 */
export const left = '[inert]:not([role="tabpanel"], #sheet [inert], [data-limited])';

/**
 * What takes the keyboard for itself. A message does not. A record that is open in a window has
 * keys of its own.
 */
const windows = '[role="menu"], [role="dialog"]:not([aria-modal="false"])';
const windowsOver = (isInPeek: boolean) =>
  `${left}, ${windows}${isInPeek ? ":not([data-peek])" : ""}`;
/** Whether a window is open that a key could be for. */
export const hasWindow = (isInPeek = false) => !!document.querySelector(windowsOver(isInPeek));
/** Whether something is open over this window. */
export const isUnder = (window: Element) =>
  [...document.querySelectorAll(`${windows}, [role="alertdialog"]`)].some(
    (one) => one !== window && !one.contains(window),
  );
/** Whether a key belongs to what somebody types in. */
export const isTyping = ({ target }: Event) =>
  target instanceof HTMLElement &&
  !!target.closest(
    "input:not([type=checkbox], [type=radio]), textarea, [contenteditable], [role=listbox]",
  );
/** Whether a key belongs to what somebody types in, or to a window that is open. */
export const isElsewhere = (event: Event, isInPeek = false) =>
  hasWindow(isInPeek) || isTyping(event);
/** Whether it ends or changes a word that is being composed. Safari marks only the key by its code. */
export const isComposing = (event: KeyboardEvent) => event.isComposing || event.keyCode === 229;
/** ⌘Z, or Ctrl and Z. */
export const isUndoKey = ({ key, metaKey, ctrlKey, altKey, shiftKey }: KeyboardEvent) =>
  key.toLowerCase() === "z" && metaKey !== ctrlKey && !altKey && !shiftKey;
