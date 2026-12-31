import { useSyncExternalStore } from "react";

import { useCrm, type Crm } from "@/features/native-blocks/crm/around";
import type { Deal } from "@/features/native-blocks/crm/deals";
import { isPaused } from "@/features/native-blocks/crm/deals/days";
import { readTask } from "@/features/native-blocks/crm/entries";
import { needsYou } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import type { Day } from "@/lib/days";
import { useToday } from "@/lib/today";
import { textsOf } from "@/sync/records/columns";
import { emptyLine } from "@/sync/records/lines";
import type { RecordsOfPage } from "@/sync/records/records";
import { useCell, useSeen } from "@/sync/records/use-records";
import type { TaskData } from "./tasks-of";

/** The next step of a deal: the one that the server chose among its open tasks. */
export type Step = {
  id: string;
  title: string;
  day: Day | undefined;
  /** Somebody finished it just now, and what comes after it is not known yet. */
  isDone: boolean;
  /** It was added here and is not saved yet. */
  isNew?: boolean;
};
/** The line of new tasks of a deal, which is the same here and on its page. */
export const lineOf = (deal: string) => `task ${deal}`;
/** What was typed there and what was not added. Only what is about this deal draws it again. */
export function useStepLine(deal: string) {
  const { records } = useSource();
  return useSyncExternalStore(
    records.lines.watch,
    () => records.lines.all()[lineOf(deal)] ?? emptyLine,
  );
}

/**
 * Which task somebody would change by the next step of a deal at this moment, without one where they
 * would add it, and whether they can. What becomes of the last one has to be known for that.
 */
export function stepNow(
  records: RecordsOfPage,
  { questions, steps }: Pick<Crm, "questions" | "steps">,
  id: string,
): { opens: boolean; task?: string | undefined } {
  const deal = records.seen(id) as Deal | undefined;
  const added = steps.added(id);
  if (!deal || deal.closed || deal.trashed_at) return { opens: false };
  const its = added && (records.lines.all()[lineOf(id)] ?? emptyLine).sent;
  const isAdding = its?.some(({ one, problem }) => one.id === added?.id && !problem);
  if (isAdding || (added && added.saw === records.get(id) && !its?.length)) return { opens: false };
  const [task] = textsOf(deal, "next_step");
  const seen = task ? (records.seen(task) as TaskData | undefined) : undefined;
  if (!task || questions.of(id)?.tasks.includes(task) || seen?.trashed_at) return { opens: true };
  return { opens: !!seen && !seen.finished_at, task };
}

/** What a card and a cell say of the next step of a deal, so that both say the same. */
export function useStep(id: string) {
  const { records, zone, canEdit } = useSource();
  const { questions, steps } = useCrm();
  const today = useToday(zone);
  const deal = useSeen(records, id) as Deal | undefined;
  const task = (deal && textsOf(deal, "next_step")[0]) ?? "";
  const seen = useSeen(records, task) as TaskData | undefined;
  const cell = useCell(records, { kind: "task", id: task, column: "line" });
  const question = useSyncExternalStore(questions.watch, () => questions.of(id));
  const added = useSyncExternalStore(steps.watch, () => steps.added(id));
  const { sent } = useStepLine(id);

  const hasEnded = !!deal?.closed;
  const isResting = !hasEnded && isPaused(deal, today);
  // The server said that this was the last one, and the deal is read again only after that.
  const isOver = !!question?.tasks.includes(task) || !!seen?.trashed_at;
  /** The one that somebody just added here, until the deal is read again. */
  const its = added && sent.find(({ one }) => one.id === added.id);
  const isAdded = !!added && (its ? !its.problem : records.get(id) === added.saw);
  let step: Step | undefined;
  if (isAdded && (!task || isOver || seen?.finished_at))
    step = { ...added, isDone: false, isNew: true };
  else if (task && seen && !isOver) {
    const said = needsYou(cell)
      ? readTask(cell.text)
      : { title: seen.title ?? "", day: seen.due ?? undefined };
    step = { id: task, title: said.title || "No name", day: said.day, isDone: !!seen.finished_at };
  }
  return {
    deal,
    /** Nothing where the deal has none, and while it is not there yet. */
    step,
    isComing: !deal || (!!task && !seen && !isOver),
    hasEnded,
    isResting,
    /** Somebody can say the next step here. */
    canSay: canEdit && !!deal && !deal.trashed_at && !hasEnded && !isResting,
    cell,
    question,
  };
}
