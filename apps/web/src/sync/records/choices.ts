import type { Choice, Own, Together } from "./together";
import type { Writing } from "./written";

/** What a person decides about words of theirs that do not go by themselves. */
export function createChoices({
  all,
  rules,
  pull,
  put,
  changed,
  send,
}: {
  all: Map<string, Writing>;
  rules: (kind: string) => Record<string, Together>;
  pull: (one: Writing) => void;
  put: (one: Writing, next: Record<string, Own>, isOwn?: boolean) => boolean;
  changed: (one: Writing) => void;
  send: (one: Writing) => void;
}) {
  return {
    choose(id: string, field: string, at: number, choice: Choice) {
      const one = all.get(id);
      const own = one?.own[field];
      if (!one || !own) return;
      pull(one);
      const next = rules(one.kind)[field]!.choose(one.own[field]!, at, choice);
      if (!put(one, { ...one.own, [field]: next }, choice === "saved")) return;
      one.last = undefined;
      changed(one);
      send(one);
    },
    /** Which of two whole texts counts after the database went back to a copy. */
    chooseAll(id: string, choice: "saved" | "mine") {
      const one = all.get(id);
      if (!one) return;
      pull(one);
      const next = Object.entries(one.own).map(([field, { saved, mine }]) => {
        return [field, { base: saved, saved, mine: choice === "saved" ? saved : mine }] as const;
      });
      if (!put(one, Object.fromEntries(next))) return;
      [one.isRestored, one.since] = [false, one.version];
      changed(one);
      send(one);
    },
    /** Give up everything that is not saved. */
    discard(id: string) {
      const one = all.get(id);
      if (!one) return;
      const next = Object.entries(one.own).map(([field, own]) => {
        return [field, { base: own.saved, saved: own.saved, mine: own.saved }] as const;
      });
      if (!put(one, Object.fromEntries(next))) return;
      one.sent = one.answer = one.refused = one.stopped = undefined;
      changed(one);
    },
    /** They looked through what they wrote, so it goes. */
    looked(id: string) {
      const one = all.get(id);
      if (!one?.isLook) return;
      pull(one);
      one.isLook = false;
      // They saw who is not there any more, so it counts as written now.
      one.since = Math.max(one.version, one.least);
      one.last = one.refused = undefined;
      changed(one);
      send(one);
    },
  };
}
