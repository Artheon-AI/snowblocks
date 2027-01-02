import { idsOf } from "@/sync/records/steps";
import type { RecordsOfPage } from "@/sync/records/records";
import { isOver, type Act } from "@/sync/records/act";

/** A deal that this person left without a next step. */
export type Question = {
  deal: string;
  /** The finish that did it. */
  by: string;
  tasks: string[];
};

const isReopening = ({ does, what, state }: Act) =>
  does === "finish" && what.did === "reopened" && state !== "refused";
const isAboutSome = ({ what }: Act, tasks: string[]) =>
  idsOf(what).some((id) => tasks.includes(id));

/**
 * What comes next for a deal, asked after somebody finished its last task here. Only the server knows
 * that it was the last one. A question waits for the page of its deal until somebody answers it. It
 * goes with the finish when that is taken back, and is there again when it counts again.
 */
export function createQuestions({ acts, watchActs }: Pick<RecordsOfPage, "acts" | "watchActs">) {
  const listeners = new Set<() => void>();
  const all = new Map<string, Question>();
  let shown = new Map<string, Question>();
  /** What was looked at. Nobody is asked twice because of the same finish. */
  const known = new Set<string>();
  /** The finish that a change is about, also by an undo and by the undo of that. */
  const finishOf = new Map<string, string>();
  /** For each finish what was done to it since, and whether it counts after that. */
  const undone = new Map<string, Map<string, boolean | undefined>>();
  /** The record on whose page somebody finished something. */
  const pages = new Map<string, string>();

  const counts = (by: string) =>
    [...(undone.get(by)?.values() ?? [])].findLast((one) => one !== undefined) ?? true;
  function look() {
    const now = acts();
    if (!now.length) {
      // The database went back to a copy, and nothing of it is known there.
      all.clear();
      [known, finishOf, undone, pages].forEach((one) => one.clear());
    }
    now.forEach((act, at) => {
      if (act.does === "undo") {
        const finish = act.target && finishOf.get(act.target);
        if (!finish) return;
        finishOf.set(act.change ?? act.id, finish);
        const since = undone.get(finish) ?? new Map<string, boolean | undefined>();
        const isBack = !!act.isAgain && act.state === "done";
        undone.set(finish, since.set(act.id, act.state === "refused" ? undefined : isBack));
        return;
      }
      if (known.has(act.id)) return;
      if (isReopening(act)) {
        known.add(act.id);
        for (const { deal, tasks } of all.values()) if (isAboutSome(act, tasks)) all.delete(deal);
      } else if (act.does === "finish" && act.state === "done") {
        known.add(act.id);
        if (act.change) finishOf.set(act.change, act.id);
        const tasks = idsOf(act.what);
        const isOpenAgain = now
          .slice(at + 1)
          .some((later) => isReopening(later) && isAboutSome(later, tasks));
        if (isOpenAgain) return;
        for (const deal of act.leaves ?? []) all.set(deal, { deal, by: act.id, tasks });
      }
    });
    // One that is taken back before it was saved has nothing yet that names it.
    const early = now.filter((act) => act.does === "undo" && !act.target && !isOver(act));
    const next = [...all].filter(
      ([, { by, tasks }]) => counts(by) && !early.some((act) => isAboutSome(act, tasks)),
    );
    const isSame =
      next.length === shown.size && next.every(([deal, one]) => shown.get(deal) === one);
    if (isSame) return;
    shown = new Map(next);
    listeners.forEach((changed) => changed());
  }
  return {
    /** Follow what this person does. */
    follow() {
      look();
      return watchActs(look);
    },
    watch: (changed: () => void) => {
      listeners.add(changed);
      return () => void listeners.delete(changed);
    },
    of: (deal: string) => shown.get(deal),
    /** They said the next step, or go on without one. */
    answered(deal: string) {
      if (all.delete(deal)) look();
    },
    /** They finished something on the page of this record. */
    finishedOn: (page: string, act: string) => void pages.set(act, page),
    /** Whether somebody finished it on the page of its deal. */
    isFromPage: ({ by, deal }: Question) => pages.get(by) === deal,
  };
}
export type Questions = ReturnType<typeof createQuestions>;
