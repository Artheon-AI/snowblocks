/** The key that shortcuts use on this machine. */
export const modifier = () => (/^(Mac|iP)/.test(navigator.platform) ? "⌘" : "Ctrl");

/**
 * What is not to be used any more, such as a page that somebody leaves, so that no key is for it.
 * A tab that just opens, a list that is read again and the oldest of many messages hold still too,
 * and the page around them goes on.
 */
export const left = '[inert]:not([role="tabpanel"], #sheet [inert], [data-limited])';
