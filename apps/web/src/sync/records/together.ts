/** What a page knows of a text that somebody writes. */
export type Own = {
  /** What `mine` began from. The same as `saved`, but for what waits for an answer. */
  base: string;
  /** What the server has, as far as this page knows. */
  saved: string;
  /** What this person sees and writes. */
  mine: string;
};
/** What a save says of a text. */
export type Sent = {
  /** The text that was saved then, letter by letter. */
  saw: string;
  want: string;
  /** What this person began from once it is saved. */
  base: string;
  /**
   * The places among the lines of `base` for which `want` has none, because somebody else took them
   * out and this person has not answered yet.
   */
  unsent?: number[];
};
/** Two people changed the same. One who took it out has nothing there. */
export type Question = {
  /** The place among the lines of `mine` that are not empty. Without a line of mine, the gap. */
  line: number;
  saved: string | undefined;
  mine: string | undefined;
};
export type Choice = "saved" | "mine" | "both";
/**
 * A line that the server kept as somebody else saved it. `want_line` is its place among the lines
 * of what was sent that are not empty, or the gap where it was taken out.
 */
export type Conflict = { saw: string; want?: string | null; want_line: number };

/**
 * How what somebody writes and what others save become one. All of it can be worked out from what
 * is given, so nothing here knows of requests or of time.
 */
export type Together = {
  /** What to save now, without what waits for an answer. Nothing if the server has it all. */
  sending: (own: Own) => Sent | undefined;
  /** Something else is saved now. */
  heard: (own: Own, saved: string) => Own;
  /** A save is done, and this is what the server has now, maybe with later changes in it. */
  answered: (own: Own, sent: Sent, saved: string, conflicts: Conflict[]) => Own;
  /**
   * The conflicts of a save that was done, when nobody can say them any more, as far as they show in
   * what the server has now. A value is refused instead, so it has none.
   */
  missed?: (sent: Sent, saved: string) => Conflict[];
  questions: (own: Own) => Question[];
  /** Whether the server has what this person sees. */
  isSaved: (own: Own) => boolean;
  /** What only this person wrote, for when nothing else may be left. */
  wrote: (own: Own) => string;
  /** Answer one of the questions, by its place among them. */
  choose: (own: Own, at: number, choice: Choice) => Own;
  /** The IDs of the records that a text names. */
  names?: (text: string) => string[];
};

/** One value, such as a title. Of two only one can stay. */
export const byValue = (tidy: (text: string) => string): Together => {
  const isAsked = ({ base, saved, mine }: Own) =>
    base !== saved && tidy(mine) !== saved && tidy(mine) !== base;
  const heard = (own: Own, saved: string): Own => {
    const mine = tidy(own.mine);
    if (mine === saved) return { base: saved, saved, mine: own.mine };
    // They changed nothing, or both sides are back where they began.
    if (mine === own.base) return { base: saved, saved, mine: saved };
    return { ...own, saved };
  };
  return {
    sending(own) {
      const [mine, { saved }] = [tidy(own.mine), own];
      return mine === saved || isAsked(own) ? undefined : { saw: saved, want: mine, base: mine };
    },
    heard,
    answered: ({ mine }, { want }, saved) => heard({ base: want, saved, mine }, saved),
    questions: (own) => (isAsked(own) ? [{ line: 0, saved: own.saved, mine: own.mine }] : []),
    isSaved: ({ saved, mine }) => tidy(mine) === saved,
    wrote: ({ saved, mine }) => (tidy(mine) === saved ? "" : mine),
    choose: ({ saved, mine }, _, choice) => ({
      ...{ base: saved, saved },
      mine: choice === "saved" ? saved : mine,
    }),
  };
};
