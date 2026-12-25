import {
  arranged,
  canDo,
  fitted,
  isArranged,
  perform,
  type Act,
  type Arranging,
  type Layout,
  type Obstacle,
  type Rail,
  type Settled,
} from "./layout";
import type { Point } from "./live";
import { createQueue } from "./queue";
import type { Block, Problem } from "./types";

type Page = {
  rail: () => Rail;
  update: (change: (rail: Rail) => Rail) => void;
  /** The layout that is saved now, and the blocks, if this page knows them. */
  saved: () => { layout: Layout; blocks: Block[]; whole: boolean; seen: Point[] } | undefined;
  /** See `Rules`, which says what these two return. */
  send: (arranging: Arranging) => Promise<Problem | "again" | undefined>;
  reread: () => Promise<boolean>;
};

/**
 * One member's acts on their own rail, for the queue that edits to blocks use too.
 * There is nobody to disagree with, so no act is ever left for the person to decide
 * between two versions. It is done again on top of whatever is saved by then. It gives way
 * when another device of theirs changed the same thing meanwhile, or when what it needs
 * is gone, and after a restore it is theirs to do again, because their rail may be
 * another one now. They are told each time, unless the rail is as they wanted it anyway.
 */
export function layoutQueue({ rail, update, saved, send, reread }: Page) {
  const queue = createQueue<Arranging, Problem | Obstacle | Settled>({
    all: () => rail().acts,
    update: (change) => update((now) => ({ ...now, acts: change(now.acts) })),
    record: () => "layout",
    ready(arranging) {
      const now = saved();
      // Another device may have placed a block that this page is yet to hear of. It
      // would lose its place in a layout made without it.
      if (!now?.whole) return undefined;
      const { layout, blocks, seen } = now;
      const next = arranged(layout, arranging, rail().made, blocks);
      if (typeof next === "string") return next;
      return { ...arranging, version: layout.version, seen, layout: next, unsaved: false };
    },
    async send(arranging) {
      const problem = await send(arranging);
      if (problem !== "layout_changed") return problem;
      // Another device was first, so this act is not saved. What is decides whether it can
      // be done again, see `verdict`. One from before a restore is not.
      const { id } = arranging;
      const change = (acts: Arranging[]) =>
        acts.map((a) => (a.id === id ? { ...a, unsaved: true } : a));
      update((now) => ({ ...now, acts: change(now.acts) }));
      await reread();
      return rail().acts.find((a) => a.id === id)?.lost ? "restored" : "unknown";
    },
    reread,
    async reconsider(_, problem) {
      // Reused is what an instance says that did it in another form, before it was restored.
      if (problem === "operation_reused" && !(await reread())) return undefined;
      return problem;
    },
    verdict(arranging) {
      const layout = saved()?.layout;
      if (!layout) return undefined;
      if (isArranged(layout.changed, arranging)) return "saved";
      if (arranging.lost) return undefined;
      // An instance accepts an act only on top of the version it was sent for. With
      // another one saved, that request cannot do anything any more.
      return layout.version === arranging.version ? undefined : "unsent";
    },
    refuse(acts, id, problem) {
      const now = saved();
      const act = acts.find((a) => a.id === id);
      if (!act) return acts;
      function isSo(one: Arranging) {
        if (!now) return false;
        const { layout, blocks } = now;
        const rail = fitted(layout, blocks);
        return (
          isArranged(layout.changed, one) ||
          (canDo(one.act, rail) && perform(rail, one.act, blocks) === rail)
        );
      }
      if (
        problem === "settled" ||
        // Nobody did this on their rail. What it was for says what became of it.
        "keep" in act.act ||
        ((problem === "restored" || problem === "operation_reused") && isSo(act))
      )
        return acts.filter((a) => a !== act);
      // Said once, however many there were.
      return acts.flatMap((a): Arranging[] =>
        a === act ? [{ ...a, state: "refused", problem }] : a.state === "refused" ? [] : [a],
      );
    },
    giveUp: (acts, id) => acts.filter((a) => a.id !== id),
  });
  return {
    act(act: Act) {
      const id = crypto.randomUUID();
      const saw = saved()?.layout.changed ?? {};
      const arranging: Arranging = { id, state: "waiting", act, saw, version: 0, seen: [] };
      update((now) => ({ ...now, made: [...now.made, id] }));
      // A newer act makes up for one that was refused.
      queue.add(arranging, (acts) => [
        ...acts.filter((a) => a.state !== "refused" || "keep" in act),
        arranging,
      ]);
      return id;
    },
    look: queue.look,
    retry: queue.retry,
    askAgain: queue.askAgain,
    discard: queue.discard,
  };
}
