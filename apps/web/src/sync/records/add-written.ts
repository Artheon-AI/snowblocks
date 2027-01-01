import type { createSaid } from "./said";
import type { createTold } from "./told";
import type { Adds, KeptWriting, KeptWritings, Writing, Written } from "./written";

/** Whoever pressed the button waits no longer than this. */
const SLOW = 2_000;

export function createAdd({
  all,
  said,
  told,
  kept,
  begin,
  changed,
  keep,
  check,
  recount,
}: {
  all: Map<string, Writing>;
  said: ReturnType<typeof createSaid>;
  told: ReturnType<typeof createTold>;
  kept: Pick<KeptWritings, "delete">;
  begin: (kind: string, id: string) => Writing;
  changed: (one: Writing) => void;
  keep: (one: Writing) => boolean;
  /** See who in it is still there, and send it then. */
  check: (one: Writing) => void;
  recount: () => void;
}) {
  /**
   * Adds one that was written in a window of its own. "waits" if the server did not answer, and then
   * it goes out later. One that the server refuses is the window's again, with the reason.
   */
  return async function add(
    { kind, id, on, adds, own }: Omit<KeptWriting, "version">,
    /** It is kept as a record now, so the window has to let go of it. */
    moved: () => void,
  ): Promise<"added" | "waits" | { refused: Written; adds: Adds }> {
    const one = begin(kind, id);
    Object.assign(one, { on, adds, own, isOwn: true, isNew: true });
    one.stopped = one.refused = undefined;
    moved();
    changed(one);
    keep(one);
    // It can name somebody who was erased since they typed it.
    check(one);
    if (one.checks) one.slow = setTimeout(() => ((one.isSlow = true), changed(one)), SLOW);
    const outcome = () => {
      if (all.get(id) !== one || !one.adds) return "added";
      const now = said.state(id);
      if (said.isNeeding(one)) return { refused: now, adds: one.adds };
      return now.isUnsaved ? "waits" : undefined;
    };
    const is = await new Promise<NonNullable<ReturnType<typeof outcome>>>((done) => {
      const look = () => {
        const is = outcome();
        if (!is) return;
        stop();
        done(is);
      };
      const stop = told.watch(id, look);
      look();
    });
    if (typeof is === "object") {
      [one.rest, one.retry, one.slow, one.stores].forEach(clearTimeout);
      all.delete(id);
      said.forget(id);
      kept.delete(id);
      recount();
      told.tell("left");
    }
    return is;
  };
}
