import type { Job, JobProgress, Requests } from "./types";

/** Nobody heard of one for so long, so the page asks how far it is. */
const SILENCE = 10_000;
/** The same for a page that gets no news yet, because it has read no record. */
const WITHOUT_NEWS = 5000;
/** How one of them goes on, for whoever began it. Nothing where nobody can say any more. */
type Over = (job: Job | undefined) => void;

/** Whether the server does nothing more for it. */
export const hasEnded = ({ state }: Pick<Job, "state">) =>
  state === "done" || state === "stopped" || state === "failed";

const numbersOf = ({ done, changed, skipped, same }: Job) => ({ done, changed, skipped, same });

/**
 * The large changes that the server works on by itself. The news say how far each of them is, and
 * the rest is read for those that somebody follows: what it waits for, how it ended, and which
 * records it skipped.
 */
export function createJobs({
  requests,
  learn,
  told,
  changed,
}: {
  requests: Pick<Requests, "job" | "stopJob">;
  /** Wait for the names of the fields of this kind, unless they are known. */
  learn: (kind: string) => Promise<void> | undefined;
  /** One of them is further. */
  told: () => void;
  /** The same, with everything that is known of one that somebody follows. */
  changed: (job: Job) => void;
}) {
  /** What the news said last of each. */
  const said = new Map<string, JobProgress>();
  const full = new Map<string, Job>();
  /** How many places follow one. */
  const followed = new Map<string, number>();
  const waiting = new Map<string, Over[]>();
  /** When something was last heard of one. */
  const heard = new Map<string, number>();
  /** Something of these is not known yet. */
  const stale = new Set<string>();
  const reading = new Set<string>();
  const stopping = new Set<string>();

  /** Its message names fields, also on a page where nobody looked at a record yet. */
  async function ask(id: string) {
    const job = await requests.job(id);
    if (job) await learn(job.kind);
    return job;
  }
  function over(id: string, job: Job | undefined) {
    const those = waiting.get(id) ?? [];
    waiting.delete(id);
    stopping.delete(id);
    those.forEach((go) => go(job));
  }
  function take(job: Job) {
    const last = full.get(job.id);
    // An answer can be older than the news that came meanwhile.
    if (last && (hasEnded(last) || last.done > job.done) && !hasEnded(job)) return;
    heard.set(job.id, performance.now());
    full.set(job.id, job);
    changed(job);
    if (hasEnded(job)) {
      const last = said.get(job.id);
      if (last) said.set(job.id, { ...last, ...numbersOf(job), ended: true });
      over(job.id, job);
    }
    told();
  }
  async function read(id: string) {
    if (reading.has(id)) return;
    reading.add(id);
    stale.delete(id);
    heard.set(id, performance.now());
    const answer = await (stopping.has(id) ? requests.stopJob(id) : ask(id));
    reading.delete(id);
    if (answer) {
      take(answer);
      // It ended while that was on its way.
      if (stale.has(id)) void read(id);
    } else if (answer === undefined) stale.add(id);
    else if (stopping.delete(id)) void read(id);
    else over(id, undefined);
  }
  const isOpen = (id: string) => {
    const job = full.get(id);
    return followed.has(id) && (!job || !hasEnded(job));
  };

  return {
    /** What the news say of them. */
    hear(progress: JobProgress[]) {
      if (!progress.length) return;
      for (const news of progress) {
        said.set(news.id, news);
        const { ended, ...one } = news;
        heard.set(one.id, performance.now());
        const last = full.get(one.id);
        if (last && !hasEnded(last) && one.done >= last.done) {
          full.set(one.id, { ...last, ...one });
          changed(full.get(one.id)!);
        }
        if (isOpen(one.id) && (ended || (last?.state === "waiting" && one.done > 0)))
          stale.add(one.id);
      }
      // The next one in line begins.
      if (progress.some(({ ended }) => ended))
        for (const id of followed.keys())
          if (isOpen(id) && full.get(id)?.state === "waiting") stale.add(id);
      told();
      stale.forEach((id) => void read(id));
    },
    /** The server answered this page, so whatever is not known yet can be asked for. */
    reached(hasNews: boolean) {
      const longest = hasNews ? SILENCE : WITHOUT_NEWS;
      const now = performance.now();
      for (const id of followed.keys())
        if (isOpen(id) && now - (heard.get(id) ?? -Infinity) > longest) stale.add(id);
      stale.forEach((id) => void read(id));
    },
    take,
    /** Everything about one that this page does not know yet. */
    ask,
    /** Read the rest of one as long as somebody needs it. */
    follow(id: string) {
      followed.set(id, (followed.get(id) ?? 0) + 1);
      if (!full.has(id)) void read(id);
      return () => {
        const left = (followed.get(id) ?? 0) - 1;
        if (left > 0) followed.set(id, left);
        else followed.delete(id);
      };
    },
    /** Everything that is known of one that somebody follows. */
    get: (id: string) => full.get(id),
    /** How it ended, once it has. */
    ended: (id: string) =>
      new Promise<Job | undefined>((go) => {
        const job = full.get(id);
        if (job && hasEnded(job)) go(job);
        else waiting.set(id, [...(waiting.get(id) ?? []), go]);
      }),
    stop(id: string) {
      stopping.add(id);
      // One that is being read is stopped right after that.
      if (reading.has(id)) stale.add(id);
      else void read(id);
    },
    /** Those that have not ended, the first one first. */
    live: () => [...said.values()].filter(({ ended }) => !ended),
    /** How far one is, if the news said more of it than that. */
    latest: (one: JobProgress) => said.get(one.id) ?? one,
    /** The one that is changing records of this kind now. Any other waits for it. */
    running(kind: string) {
      const live = [...said.values()].filter(({ ended }) => !ended);
      const first = live.find(({ done }) => done > 0) ?? live[0];
      return first?.kind === kind ? first : undefined;
    },
    /** The database went back to a copy, which knows nothing of them. */
    restored() {
      [said, full, stale, stopping, heard].forEach((all) => all.clear());
      [...waiting.keys()].forEach((id) => over(id, undefined));
      told();
    },
  };
}
export type Jobs = ReturnType<typeof createJobs>;
