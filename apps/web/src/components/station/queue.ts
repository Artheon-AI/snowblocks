/**
 * Changes a person made that are not known to be saved, for any kind of record.
 * Those to one record go one after another. Each is on its way, waits for one that
 * is, or is left for the person to decide about. What a kind of record needs beyond
 * that, such as whether two people's changes can conflict, is in its `Rules`.
 *
 * It lives as long as the page. This is no queue for working offline: nothing of it is
 * stored, a closed page forgets it, and no work on the instance may wait for it.
 */
export type Queued = {
  /** Names the operation. Trying again repeats it. */
  id: string;
  /** After "unknown" it may have been saved. */
  state: "waiting" | "sending" | "unknown" | "refused";
  /** Under way for long enough to say so. */
  slow?: boolean;
  /** Sent again after its outcome was unknown. */
  retried?: boolean;
  /**
   * Made from a history that the instance no longer has. What is saved now cannot tell
   * whether it was saved then. Only the instance can, when it is asked the same again.
   */
  lost?: boolean;
};

/** Everything is looked up when it is needed, so a queue holds nothing itself. */
export type Rules<E extends Queued, Problem extends string> = {
  /** What is queued now, oldest first. */
  all: () => E[];
  update: (change: (all: E[]) => E[]) => void;
  /** Which record it changes. */
  record: (edit: E) => string;
  /**
   * The edit as it can be sent now that those before it are settled, or why it cannot be
   * saved. Nothing while that is not known yet. Then `look` asks again. Never asked about
   * one that is `lost`.
   */
  ready: (edit: E) => E | Problem | undefined;
  /**
   * Nothing is returned for one that is saved. By then it has left the queue. After
   * "again" the answer is from a history that ended meanwhile, so the edit is `lost` and
   * is asked about once more when its turn comes.
   */
  send: (edit: E) => Promise<Problem | "unknown" | "again" | undefined>;
  /** Read a complete list and take it in. Says whether there was one. */
  reread: () => Promise<boolean>;
  /**
   * Learn what is saved now. Returns the edit if it can be sent after all, or why not.
   * Nothing if it takes a new list to tell, and there is none.
   */
  reconsider: (edit: E, problem: Problem) => Promise<E | Problem | undefined>;
  /** What the saved records say of an edit that nobody answered. "unsent" sends it afresh. */
  verdict: (edit: E) => "saved" | "unsent" | Problem | undefined;
  /** Keep what the person wanted, for them to decide about. */
  refuse: (all: E[], id: string, problem: Problem) => E[];
  /** Forget an edit the person gave up. */
  giveUp: (all: E[], id: string) => E[];
};

/** How long an edit takes before the page says that it is still being saved. */
const SLOW = 300;

/** The edit to this record that every later one waits for. */
export const first = <E extends Queued>(all: E[], same: (edit: E) => boolean) =>
  all.find((e) => e.state !== "refused" && same(e));

export function createQueue<E extends Queued, Problem extends string>(rules: Rules<E, Problem>) {
  const { all, update, record } = rules;
  const find = (id: string) => all().find((e) => e.id === id);
  const head = (of: string) => first(all(), (e) => record(e) === of);
  const patch = (id: string, changes: Partial<Queued>) =>
    update((edits) => edits.map((e) => (e.id === id ? { ...e, ...changes } : e)));

  /**
   * An edit from before a restore. Their own later ones too, which they made on top of what
   * is gone. One that was sent before then is asked about as it was.
   */
  const old = (edit: E) => (edit.retried ? edit : ("restored" as Problem));
  const isUnderWay = (of: string) => all().some((e) => e.state === "sending" && record(e) === of);
  /** Go on with a record as far as possible without an answer. */
  function next(of: string) {
    // After a restore one that was finished is asked about again, in front of one on its way.
    if (isUnderWay(of)) return;
    for (let edit = head(of); edit; edit = head(of)) {
      const { id, state } = edit;
      const found =
        state === "unknown" ? rules.verdict(edit) : edit.lost ? old(edit) : rules.ready(edit);
      if (!found) return;
      if (typeof found === "object") return void attempt(found);
      if (found === "unsent") patch(id, { state: "waiting", retried: false });
      else if (found === "saved") update((edits) => edits.filter((e) => e.id !== id));
      else update((edits) => rules.refuse(edits, id, found as Problem));
    }
  }
  async function attempt(edit: E) {
    const { id } = edit;
    update((edits) => edits.map((e) => (e.id === id ? { ...edit, state: "sending" } : e)));
    const slow = setTimeout(() => patch(id, { slow: true }), SLOW);
    const outcome = await rules.send(edit);
    clearTimeout(slow);
    // Saved, or told so before this answer came.
    if (!outcome || !find(id)) return next(record(edit));
    // Authority is checked before anything else, so a retry refused for lack of it
    // says nothing about the attempt before.
    const lacking = outcome === "unauthorized" || outcome === "forbidden";
    if (outcome === "again") {
      patch(id, { state: "waiting", retried: true });
      return next(record(edit));
    }
    if (outcome === "unknown" || (edit.retried && lacking)) {
      patch(id, { state: "unknown" });
      return next(record(edit));
    }
    // Nobody can decide about a refusal without what is saved now. That can be another
    // history than the one that the page went on to after an earlier restore.
    const known = outcome !== "restored" || (await rules.reread());
    const refused = find(id);
    const found = refused && known ? await rules.reconsider(refused, outcome) : undefined;
    // What was read may have settled it.
    if (find(id)) {
      if (typeof found === "object") return attempt(found);
      // Asked again once there is a list. Until then nothing says that it is so already.
      if (!found) patch(id, { state: "unknown", retried: true, lost: true });
      else update((edits) => rules.refuse(edits, id, found));
    }
    next(record(edit));
  }
  /** Repeat an edit whose outcome is unknown. It is saved once at most. */
  function retry(id: string) {
    const edit = find(id);
    if (edit?.state !== "unknown") return;
    // The later ones to a record wait for the first.
    if (head(record(edit)) !== edit || isUnderWay(record(edit))) return;
    void attempt({ ...edit, retried: true });
  }
  return {
    /** Add an edit. Going on with a record also asks again about an unanswered one. */
    add(edit: E, enqueue: (all: E[]) => E[]) {
      update(enqueue);
      const before = head(record(edit));
      if (before?.state === "unknown") retry(before.id);
      else next(record(edit));
    },
    retry,
    /**
     * Repeat all whose outcome is unknown, because the answer can be another one now. One
     * after another for each record, see `next`.
     */
    askAgain: () => {
      update((edits) =>
        edits.map((e) => (e.state === "unknown" ? { ...e, state: "waiting", retried: true } : e)),
      );
      new Set(all().map(record)).forEach(next);
    },
    /** Give up an edit that was refused, or stop asking about one. */
    discard: (id: string) => {
      const edit = find(id);
      if (edit?.state !== "refused" && edit?.state !== "unknown") return;
      update((edits) => rules.giveUp(edits, id));
      next(record(edit));
    },
    /** Look at every record again, because something else is saved now. */
    look: () => new Set(all().map(record)).forEach(next),
  };
}
