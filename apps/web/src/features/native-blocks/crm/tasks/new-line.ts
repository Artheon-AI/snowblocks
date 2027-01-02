import type { Day } from "@/lib/days";
import type { Adding, Named } from "@/sync/records/types";
import { readLine } from "./line";

/** What somebody chose beside the words of the line, which counts more than they do. */
export type Chosen = {
  /** The day on which they began to type. "Tomorrow" is the one after it, also past midnight. */
  on: Day;
  /** Null is nothing at all, whatever the words say. */
  record?: Named | null;
  day?: Day | null;
};

/** What a line says, with what was chosen by hand. */
export function readWith(text: string, { on, day }: Chosen) {
  const read = readLine(text, on);
  // A day that is not wanted stays in the words.
  if (day === null) return { ...read, title: text.trim(), day: undefined };
  return { ...read, day: day ?? read.day };
}

/** The task that such a line makes. Without an owner it belongs to whoever adds it. */
export const newTask = (
  { title, day }: { title: string; day?: Day | undefined },
  { owner, about }: { owner?: string | null | undefined; about: Named[] },
): Adding => ({
  ...{ kind: "task", id: crypto.randomUUID() },
  add: {
    title,
    ...(day && { due: day }),
    ...(owner !== undefined && { owner }),
    ...(about.length && { about: about.map(({ kind, id }) => ({ kind, id })) }),
  },
});
