import { createOptions } from "./options";
import { retryAfter } from "./store";
import type { Field } from "./types";

/** What the records of each kind can say, once the server answered, with what this person changes. */
export function createFields({
  ask,
  isWatched,
  learned,
  told,
}: {
  /** Null if the server refused, and nothing if nobody answered. */
  ask: (kind: string) => Promise<Field[] | null | undefined>;
  /** Whether anything on the page needs them. */
  isWatched: () => boolean;
  /** The server said what there is, before anybody else hears of it. */
  learned?: (kind: string, before: Field[] | undefined, now: Field[]) => void;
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
  const learning = new Map<string, "asked" | "again" | "failed" | "refused">();
  let failures = 0;
  let later: ReturnType<typeof setTimeout> | undefined;
  const hasFailed = (kind: string) => ["failed", "refused"].includes(learning.get(kind) ?? "");
  const reached = () =>
    learning.forEach((state, kind) => {
      if (state === "failed") void learn(kind);
    });
  /** A page that shows nothing without them asks by itself, as its lists do. */
  function askLater() {
    clearTimeout(later);
    later = setTimeout(() => {
      learning.forEach((state, kind) => state === "refused" && learning.set(kind, "failed"));
      if (isWatched()) reached();
    }, retryAfter(++failures));
  }
  const isAsking = (kind: string) => learning.has(kind) && !hasFailed(kind);
  const answers = new Map<string, Promise<void>>();
  /** Ask for the fields of a kind, unless an answer is on its way, and wait for that. */
  function learn(kind: string): Promise<void> {
    if (!isAsking(kind)) answers.set(kind, askFor(kind));
    return answers.get(kind)!;
  }
  async function askFor(kind: string) {
    learning.set(kind, "asked");
    told();
    const moment = options.moment();
    const answer = await ask(kind);
    const isOld = learning.get(kind) === "again";
    if (answer) {
      const before = answered.get(kind);
      answered.set(kind, answer);
      options.answered(kind, moment);
      fields.set(kind, options.over(kind, answer));
      learning.delete(kind);
      failures = 0;
      learned?.(kind, before, answer);
    } else {
      learning.set(kind, answer === null ? "refused" : "failed");
      askLater();
    }
    told();
    if (isOld) await learn(kind);
  }
  /** Ask for the fields of a kind once more, and wait for an answer from after this moment. */
  function learnAnew(kind: string) {
    if (isAsking(kind)) learning.set(kind, "again");
    return learn(kind);
  }
  return {
    fields,
    options,
    learn,
    learnAnew,
    hasFailed,
    /**
     * Something is different by now, so an answer that is on its way can be too old. What the
     * server refused waits for the next attempt.
     */
    allAgain: () =>
      new Set([...fields.keys(), ...learning.keys()]).forEach((kind) => {
        if (learning.get(kind) !== "refused") void learnAnew(kind);
      }),
    /** The server can be reached again. What it refused waits for the next attempt. */
    reached,
  };
}
