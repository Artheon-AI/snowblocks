/** The open pages of this browser, in every window, and the word that one of them is gone. */
export type Pages = {
  /**
   * The name of this page for as long as it lives. No store has it, so a reload and a duplicated
   * tab each have another one.
   */
  own: string;
  /** Call this once that page is gone. Of several that ask, one is called at a time. */
  whenGone: (page: string, call: () => void) => void;
};

const lockOf = (page: string) => `snowblocks:page:${page}`;

/** A page holds a lock while it lives, and the browser gives it on once the page is gone. */
function pagesWithLocks(own: string): Pages {
  const hold = () =>
    // Nothing ever ends it but the page.
    void navigator.locks
      .request(lockOf(own), {}, () => new Promise<never>(() => {}))
      .catch(() => {});
  hold();
  // A browser can take the lock away while the page is in its memory.
  window.addEventListener("pageshow", ({ persisted }) => persisted && hold());
  return {
    own,
    whenGone: (page, call) =>
      void navigator.locks.request(lockOf(page), {}, call).catch((error: unknown) => {
        // The browser refuses locks. What is there stays for the next page.
        if (!(error instanceof DOMException)) throw error;
      }),
  };
}

/** So long a page has to say that it is there. */
const PATIENCE = 1_000;
/** And so long until it is asked once more. */
const AGAIN = 5_000;
/**
 * Without HTTPS there are no locks, so a page asks the other one. One that sleeps does not answer,
 * and counts as gone. It has to look what became of its things when it wakes.
 */
function pagesWithQuestions(own: string): Pages {
  const channel = new BroadcastChannel("snowblocks:pages");
  const open = new Map<string, () => void>();
  channel.onmessage = ({ data }: MessageEvent<{ asks?: string; here?: string }>) => {
    if (data.asks === own) channel.postMessage({ here: own });
    if (data.here) open.get(data.here)?.();
  };
  function whenGone(page: string, call: () => void) {
    const gone = setTimeout(() => (open.delete(page), call()), PATIENCE);
    open.set(page, () => {
      clearTimeout(gone);
      open.delete(page);
      setTimeout(() => whenGone(page, call), AGAIN);
    });
    channel.postMessage({ asks: page });
  }
  return { own, whenGone };
}

let here: Pages | undefined;
const hasLocks = () => !!(navigator.locks as LockManager | undefined);
/** This page among the others. */
export const pagesHere = () =>
  (here ??= (hasLocks() ? pagesWithLocks : pagesWithQuestions)(crypto.randomUUID()));
