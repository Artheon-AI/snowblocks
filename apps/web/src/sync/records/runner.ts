import { retryAfter, type Store } from "./store";

/** At the earliest after so long it runs again. */
const PAUSE = 2000;

/**
 * Asks for something again after it changed, while somebody looks at it. What was asked for in
 * another history than that of now does not count.
 */
export function createRunner<Found>({
  store,
  read,
  done,
}: {
  store: Pick<Store, "history">;
  /** Ask for it. Nothing if nobody answered. */
  read: (isLate: () => boolean) => Promise<Found | undefined>;
  /** Here it is, or nothing after a failure. */
  done: (found: Found | undefined) => void;
}) {
  let viewers = 0;
  let isRunning = false;
  /** Something changed since it began to run. */
  let isOld = true;
  let failures = 0;
  /** Not to run before. What takes long runs less often. */
  let earliest = 0;
  /** Somebody asked for it anew since it began to run, and waits for no pause. */
  let isUrgent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Those who wait until nothing is asked for. */
  let waiting: (() => void)[] = [];
  function free() {
    const all = waiting;
    waiting = [];
    all.forEach((go) => go());
  }

  /** Run when it is time, if anybody looks at it. */
  function plan() {
    clearTimeout(timer);
    if (!viewers || !isOld || isRunning) return;
    timer = setTimeout(() => void run(), Math.max(0, earliest - performance.now()));
  }
  /** Ask for something. Nothing comes back from another history. */
  async function ask<T>(what: (isLate: () => boolean) => Promise<T>) {
    const began = store.history();
    const isLate = () => began !== store.history();
    isRunning = true;
    const answer = await what(isLate);
    isRunning = false;
    if (!isLate()) return { answer };
    isOld = true;
    return undefined;
  }
  async function run() {
    // More of it is on its way, and this runs right after.
    if (isRunning) return;
    const started = performance.now();
    [isOld, isUrgent] = [false, false];
    const found = await ask(read);
    if (found?.answer) {
      failures = 0;
      const ended = performance.now();
      earliest = isUrgent ? 0 : ended + Math.max(PAUSE, 10 * (ended - started));
      done(found.answer);
    } else if (found) {
      isOld = true;
      earliest = performance.now() + retryAfter(++failures);
      done(undefined);
    }
    plan();
    free();
  }

  return {
    isRunning: () => isRunning,
    /** Whether somebody looks at it. */
    isShown: () => viewers > 0,
    /** Follow it while somebody looks at it. */
    show() {
      viewers++;
      plan();
      return () => {
        viewers--;
        plan();
      };
    },
    /** It changed. */
    hear() {
      isOld = true;
      plan();
    },
    /** Ask for more of it. It does not run meanwhile. */
    async more<T>(what: (isLate: () => boolean) => Promise<T>, take: (answer: T) => void) {
      if (isRunning) return;
      const found = await ask(what);
      if (found) take(found.answer);
      plan();
      free();
    },
    /** Done once nothing else is asked for, so that somebody can ask for more. */
    idle: () => (isRunning ? new Promise<void>((go) => waiting.push(go)) : Promise.resolve()),
    /** Run again without a pause, because it failed, or somebody waits for what there is now. */
    restart() {
      [isOld, earliest, isUrgent] = [true, 0, true];
      plan();
    },
  };
}
