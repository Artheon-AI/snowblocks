import type { Day } from "@/lib/days";
import type { Hands } from "@/lib/hands";
import type { Query } from "./types";

/**
 * The next questions after an answer that is still for the day before. The clock of a machine can be
 * wrong, and then no question helps, so there are only these: for two hours, and with every pause as
 * long as all that came before it.
 */
const AGAIN = [0.5, 0.5, 1, 2, 4, 8, 16, 32, 64].map((minutes) => minutes * 60_000);
/** So often it looks whether what waits for the hands of a person can move. */
const LOOKS = 1000;

/** The earlier one of two, of which one can be missing. */
export const earlier = (one: Day | null | undefined, other: Day | null | undefined) =>
  one && other ? (one < other ? one : other) : (one ?? other ?? undefined);

/** What a list knows of the day. */
export type DayOfList = {
  /** The day of the workspace. Missing until the page says it. */
  today: () => Day | undefined;
  /** Nothing may move, because a pointer is about to press. */
  isPointing: () => boolean;
  /** An answer came, for this day. */
  answered: (day: Day | undefined) => void;
  /** Something of another day is here, and waits until it disturbs nobody. */
  waits: () => void;
};
/** What can be of a day: a list, a board, or the cells in which a search stands. */
type OfDay = {
  query: Query;
  /** The day for which the server worked it out, if a day decided anything. */
  forDay: () => Day | undefined;
  /** Ask for it again, once somebody looks at it. */
  askAgain: () => void;
  /** Records of these kinds can be others. */
  hear: (kinds: string[]) => void;
  /** Another day began. This works out what it can by itself. */
  dayBegan?: () => void;
  /** Show what waits, if it may move now. Gives false while something still waits. */
  turn?: (hands: Hands) => boolean;
};

/**
 * What a page does when a day begins. The one place that asks again for what the server worked out
 * for the day before.
 */
export function createNewDay({
  each,
  hands,
  kinds,
}: {
  each: (does: (one: OfDay) => void) => void;
  hands: Hands;
  /** All that this page has records of. */
  kinds: () => string[];
}) {
  let today: Day | undefined;
  let tries = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /** It is time to ask, and the page is away. */
  let isDue = false;
  let turning: ReturnType<typeof setInterval> | undefined;
  const isOver = (day: Day | undefined) => !!day && !!today && day < today;

  function ask() {
    timer = undefined;
    isDue = hands.isAway();
    if (isDue) return;
    each((one) => {
      if (isOver(one.forDay())) one.askAgain();
    });
  }
  function plan(pause: number) {
    clearTimeout(timer);
    isDue = false;
    timer = setTimeout(ask, pause);
  }
  function turn() {
    let isWaiting = false;
    each((one) => {
      if (one.turn?.(hands) === false) isWaiting = true;
    });
    if (isWaiting) return;
    clearInterval(turning);
    turning = undefined;
  }
  const day: DayOfList = {
    today: () => today,
    isPointing: () => !hands.rest(),
    answered(day) {
      if (!isOver(day) || timer !== undefined || isDue || tries >= AGAIN.length) return;
      plan(AGAIN[tries++]!);
    },
    waits: () => void (turning ??= setInterval(turn, LOOKS)),
  };
  return {
    /** What each list knows of it. */
    day,
    /** What the page says of it. */
    days: {
      /**
       * This is the day of the workspace now. What a page knows of it by itself follows at once,
       * and after the pause it asks for what the server worked out for the day before.
       */
      begin(day: Day, pause: number) {
        if (day === today) return;
        today = day;
        tries = 0;
        each((one) => one.dayBegan?.());
        plan(pause);
      },
      /** Another day began for whoever looks. A search finds moments by what their cells say. */
      beganHere: () =>
        each((one) => {
          if (one.query.search && one.query.shown) one.askAgain();
        }),
      /** The days begin at another hour now, so what goes by days can have other records. */
      moved: () => each((one) => one.hear(kinds())),
    },
    /** The server answered this page, so it is not away any more. */
    goOn: () => {
      if (isDue) ask();
    },
  };
}
