import { createOptions } from "./options";
import { retryAfter } from "./store";
import type { Field } from "./types";

/** What the records of each kind can say, once the server answered, with what this person changes. */
export function createFields({
  ask,
  isWatched,
  told,
}: {
  ask: (kind: string) => Promise<Field[] | undefined>;
  /** Whether anything on the page needs them. */
  isWatched: () => boolean;
  /** Something is different. */
  told: () => void;
}) {
  const fields = new Map<string, Field[]>();
  /** The same without what this person changes at the moment. */
  const answered = new Map<string, Field[]>();
  const options = createOptions(() => {
    answered.forEach((all, kind) => fields.set(kind, options.over(kind, all)));
    told();
  });
  const learning = new Map<string, "asked" | "again" | "failed">();
  let failures = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const retry = () =>
    learning.forEach((state, kind) => {
      if (state === "failed") void learn(kind);
    });
  /** A page that shows nothing without them asks by itself, as its lists do. */
  function askLater() {
    clearTimeout(later);
    later = setTimeout(() => isWatched() && retry(), retryAfter(++failures));
  }
  const isAsking = (kind: string) => learning.has(kind) && learning.get(kind) !== "failed";
  async function learn(kind: string) {
    if (isAsking(kind)) return;
    learning.set(kind, "asked");
    told();
    const moment = options.moment();
    const answer = await ask(kind);
    const isOld = learning.get(kind) === "again";
    if (answer) {
      answered.set(kind, answer);
      options.answered(kind, moment);
      fields.set(kind, options.over(kind, answer));
      learning.delete(kind);
      failures = 0;
    } else {
      learning.set(kind, "failed");
      askLater();
    }
    told();
    if (isOld) void learn(kind);
  }
  return {
    fields,
    options,
    learn,
    hasFailed: (kind: string) => learning.get(kind) === "failed",
    /** Something is different by now, so an answer that is on its way can be too old. */
    allAgain: () =>
      new Set([...fields.keys(), ...learning.keys()]).forEach((kind) => {
        if (isAsking(kind)) learning.set(kind, "again");
        else void learn(kind);
      }),
    /** The server can be reached again. */
    retry,
  };
}
