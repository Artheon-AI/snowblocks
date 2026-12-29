/** Counted, to know that a run did what it says. */
export type Tally = Record<string, number>;
export const count = (tally: Tally, what: string) => void (tally[what] = (tally[what] ?? 0) + 1);
