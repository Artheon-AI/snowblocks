import type { OwnRun, RunNews, RunOnRecord, RunValue } from "./types";

/** An agent that changed something this recently is still at work, in milliseconds. */
const AT_WORK = 30_000;

/** What an agent changed on a record, for the line there. */
export type RunLine = Pick<RunOnRecord, "run" | "person" | "agent" | "values"> & {
  /** It goes on, so nobody takes anything back yet. */
  isWorking: boolean;
};
/** What the newest agent of this person did, for the line over the pages. */
export type OwnLine = OwnRun & { isWorking: boolean };
/** A value that still says what an agent made of it. */
export type Marked = Pick<RunOnRecord, "person" | "agent"> & { value: RunValue };
/** What an answer says for good. How long the agent did nothing is another number each time. */
type Said = Omit<RunOnRecord, "quiet">;
type Seen = { line: RunLine | undefined; marks: Map<string, Marked> };

/**
 * What agents changed, as far as somebody still has a line about it. Which runs those are the server
 * decides. It says so with each record, and tells with the news which of them are over since.
 */
export function createRuns(
  /** Something else is so on this record. */
  changed: (id: string) => void,
  /** The same for the line over the pages. */
  ownChanged: () => void,
) {
  let of = new Map<string, Said[]>();
  /** Until when a run is at work, as an answer with one of its records had it. */
  const answered = new Map<string, number>();
  /** Until when each run is at work, and the revision as of which these are all. */
  let live: { until: Map<string, number>; at: number } | undefined;
  let own: { did: OwnRun; until: number } | undefined;
  let mark = "";
  /** This person is done with these, whether the server knows it already or not. */
  const kept = new Set<string>();
  const seen = new Map<string, Seen>();
  let ownSeen: OwnLine | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const untilOf = (quiet: number) => performance.now() + AT_WORK - quiet;
  const isWorking = (until = 0) => until > performance.now();
  /** An answer from after the last news can have a run that those did not know. */
  const isLive = ({ run, recent, began }: Said) =>
    recent && !kept.has(run) && (!live || live.until.has(run) || began > live.at);
  const isMarked = (one: Said) =>
    isLive(one) || (own?.did.run === one.run && !kept.has(one.run));

  function tell(id: string) {
    seen.delete(id);
    changed(id);
  }
  function tellAll() {
    ownSeen = undefined;
    ownChanged();
    [...of.keys()].forEach(tell);
  }
  /** Tell everybody again once the next agent is no longer at work. */
  function wait() {
    clearTimeout(timer);
    const now = performance.now();
    const known = [...(live?.until.values() ?? []), ...answered.values(), own?.until ?? 0];
    const all = known.filter((until) => until > now);
    if (!all.length) return;
    const next = () => (tellAll(), wait());
    timer = setTimeout(next, Math.min(...all) - now + 1);
  }
  function seenOf(id: string): Seen {
    const known = seen.get(id);
    if (known) return known;
    const all = of.get(id) ?? [];
    const first = all.find(isLive);
    const marks = new Map<string, Marked>();
    for (const { person, agent, values } of all.filter(isMarked))
      for (const value of values)
        if (value.stands && !marks.has(value.field))
          marks.set(value.field, { person, agent, value });
    const line = first && {
      ...{ run: first.run, person: first.person, agent: first.agent, values: first.values },
      isWorking: isWorking(live?.until.get(first.run)) || isWorking(answered.get(first.run)),
    };
    const now = { line, marks };
    seen.set(id, now);
    return now;
  }

  return {
    /** An answer has this record. Gives whether something else is so on it. */
    take(id: string, answer: RunOnRecord[] = []) {
      const runs = answer.map(({ quiet, ...run }) => {
        if (isWorking(untilOf(quiet))) answered.set(run.run, untilOf(quiet));
        return run;
      });
      if (runs.length) wait();
      if (JSON.stringify(of.get(id) ?? []) === JSON.stringify(runs)) return false;
      if (runs.length) of.set(id, runs);
      else of.delete(id);
      seen.delete(id);
      return true;
    },
    hear({ mark: next, live: all, own: did }: RunNews, revision: number) {
      mark = next;
      live = { until: new Map(all.map(({ run, quiet }) => [run, untilOf(quiet)])), at: revision };
      // What is left of a large run is counted only when something was about it.
      const left = did?.did ?? (own?.did.run === did?.run ? own?.did.did : undefined);
      own = did && left ? { did: { ...did, did: left }, until: untilOf(did.quiet) } : undefined;
      tellAll();
      wait();
    },
    /** What the page tells the server that it heard. */
    mark: () => mark,
    line: (id: string) => seenOf(id).line,
    /** What an agent made of the first of these fields that it changed. */
    marked(id: string, fields: string[]) {
      const { marks } = seenOf(id);
      if (!marks.size) return undefined;
      const field = fields.find((one) => marks.has(one));
      return field === undefined ? undefined : marks.get(field);
    },
    /** Everything on this record that still says what an agent made of it. */
    marks: (id: string) => seenOf(id).marks,
    own(): OwnLine | undefined {
      if (!own || kept.has(own.did.run)) return undefined;
      return (ownSeen ??= { ...own.did, isWorking: isWorking(own.until) });
    },
    /** Whether the server said that nobody has a line about it any more. */
    isOver: (run: string) => kept.has(run) || (!!live && !live.until.has(run)),
    /** This person is done with it, or the server said that they are not. */
    keep(run: string, isKept = true) {
      if (isKept) kept.add(run);
      else kept.delete(run);
      tellAll();
    },
    /** The database went back to a copy. */
    restored() {
      const ids = [...of.keys()];
      [of, live, own, mark] = [new Map(), undefined, undefined, ""];
      kept.clear();
      answered.clear();
      clearTimeout(timer);
      ownSeen = undefined;
      ownChanged();
      ids.forEach(tell);
    },
  };
}
export type Runs = ReturnType<typeof createRuns>;
