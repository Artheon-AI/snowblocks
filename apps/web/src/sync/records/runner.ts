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
  isAllowed = () => true,
}: {
  store: Pick<Store, "history">;
  /** Ask for it. Nothing if nobody answered, and null if the server refused. */
  read: (isLate: () => boolean) => Promise<Found | null | undefined>;
  /** Here it is, or nothing after a failure. */
  done: (found: Found | undefined) => void;
  /** Whether it can be asked for at all. Whoever changes that calls `restart`. */
  isAllowed?: () => boolean;
}) {
  let viewers = 0;
  let isRunning = false;
  /** Something changed since it began to run. */
  let isOld = true;
  /** How often in a row all of it failed, and how often more of it did. */
  const failures = { all: 0, more: 0 };
  /** The server answered last that it does not say this. */
  let isRefused = false;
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
    if (!viewers || !isOld || isRunning || !isAllowed()) return;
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
  /** Nobody gave it, so it runs again after a pause, which is longer each time. */
  function failed(isBecauseRefused: boolean, what: keyof typeof failures) {
    [isOld, isRefused] = [true, isBecauseRefused];
    earliest = performance.now() + retryAfter(++failures[what]);
  }
  async function run() {
    // More of it is on its way, and this runs right after.
    if (isRunning || !isAllowed()) return;
    const started = performance.now();
    [isOld, isUrgent] = [false, false];
    const found = await ask(read);
    if (found?.answer) {
      [failures.all, isRefused] = [0, false];
      const ended = performance.now();
      earliest = isUrgent ? 0 : ended + Math.max(PAUSE, 10 * (ended - started));
      done(found.answer);
    } else if (found) {
      failed(found.answer === null, "all");
      done(undefined);
    }
    plan();
    free();
  }

  /** Run again without a pause. */
  function restart() {
    [isOld, earliest, isUrgent] = [true, 0, true];
    plan();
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
    async more<T>(
      what: (isLate: () => boolean) => Promise<T | null | undefined>,
      take: (answer: T | undefined) => void,
    ) {
      if (isRunning || !isAllowed()) return;
      const found = await ask(what);
      if (found?.answer) failures.more = 0;
      else if (found) failed(found.answer === null, "more");
      if (found) take(found.answer ?? undefined);
      plan();
      free();
    },
    /** Done once nothing else is asked for, so that somebody can ask for more. */
    idle: () => (isRunning ? new Promise<void>((go) => waiting.push(go)) : Promise.resolve()),
    /** Run again without a pause, because somebody waits for what there is now. */
    restart,
    /**
     * The server answered something else, so it can be reached again. Whatever failed without an
     * answer does not wait any longer. What it refused it would only refuse once more.
     */
    reached: () => {
      if (!isRefused && (failures.all || failures.more)) restart();
    },
  };
}
