import type { Day } from "@/lib/days";
import type { RecordData } from "@/sync/records/types";

/** The line in which somebody says the next step of a deal, on its card. */
export type StepLine = {
  deal: string;
  /** The task that stood there when it opened. What they type goes into no other. */
  task?: string | undefined;
  /** It asks what comes next. */
  isAsked?: boolean;
};
/** A next step that somebody just added, until the deal says it itself. */
export type AddedStep = {
  id: string;
  title: string;
  day: Day | undefined;
  /** The deal as it was then. */
  saw: RecordData | undefined;
};

/**
 * What goes on with the next steps on the cards. Only one line is open at a time, and the board
 * holds still for it.
 */
export function createStepLines() {
  const listeners = new Set<() => void>();
  let line: StepLine | undefined;
  /** The last finish on a card. If it leaves the deal without a step, that card asks. */
  let last: { deal: string; act: string } | undefined;
  const added = new Map<string, AddedStep>();
  const changed = () => listeners.forEach((tell) => tell());
  return {
    watch: (tell: () => void) => {
      listeners.add(tell);
      return () => void listeners.delete(tell);
    },
    line: () => line,
    lineOf: (deal: string) => (line?.deal === deal ? line : undefined),
    open(next: StepLine) {
      line = next;
      changed();
    },
    /** This very line is over. Another one can be open already. */
    close(one: StepLine) {
      if (line !== one) return;
      line = undefined;
      changed();
    },
    /** Somebody finished the step of this deal on its card. */
    finished(deal: string, act: string) {
      last = { deal, act };
      changed();
    },
    /** The finish on the card of this deal after which that asks. */
    finishOf: (deal: string) => (last?.deal === deal ? last.act : undefined),
    /** They go on without an answer. The question waits on the page of the deal. */
    leaveQuestion(deal: string) {
      if (last?.deal !== deal) return;
      last = undefined;
      changed();
    },
    added: (deal: string) => added.get(deal),
    add(deal: string, step: AddedStep) {
      added.set(deal, step);
      changed();
    },
    /** It was not added after all. The line says why, and the deal has no such step. */
    notAdded(deal: string, id: string) {
      if (added.get(deal)?.id === id && added.delete(deal)) changed();
    },
  };
}
export type StepLines = ReturnType<typeof createStepLines>;
