import type { Act } from "@/sync/records/act";
import { isOver } from "@/sync/records/act";
import type { RecordsOfPage } from "@/sync/records/records";
import { idsOf } from "@/sync/records/steps";
import type { Named } from "@/sync/records/types";
import { hasPage } from "@/lib/kinds";
import type { RecordKind } from "@/lib/place";
import type { Day } from "@/lib/days";
import type { TaskData } from "./tasks-of";

/**
 * Tasks that somebody goes through one after another. Which ones they are and in which order is
 * settled when they begin. What each of them says is read as it is now.
 */
export type Walk = {
  /** Those of another workspace mean nothing here. */
  records: RecordsOfPage;
  ids: string[];
  /** The place of the one that they are at. Behind the last one is the end. */
  at: number;
  /** Whose tasks they are, if they are not everyone's. */
  owner?: string | undefined;
  /** To which day this person moved a task here. */
  moved: Record<string, Day>;
  /** What this person changed about a task here, by the task. Nobody has to tell them. */
  own: Record<string, true>;
  /** The finish of a task that was about a deal, until the server says what that left. */
  finishing: Record<string, string>;
  /** Deals that a finished task left without a next step, until somebody says one or skips it. */
  asks: Record<string, Named>;
  /** Those that were passed over on the way to this one, because somebody else was first. */
  passed: string[];
};
export const walkOf = (records: RecordsOfPage, ids: string[], owner: string | undefined): Walk => ({
  ...{ records, ids, owner, at: 0, moved: {}, own: {}, finishing: {}, asks: {}, passed: [] },
});

/** How a task stands. Whoever counts them needs exactly one of these for each. */
export type Standing = "open" | "done" | "later" | "deleted" | "given" | "unsaved";

/** The task as it is now, with what this person did to it. */
export const taskIn = ({ records }: Walk, id: string) => records.seen(id) as TaskData | undefined;
/** What this person did to whole records like this one that nobody knows to be saved. */
export const pendingOf = (records: RecordsOfPage, id: string) =>
  records.acts().filter((act) => !isOver(act) && idsOf(act.what).includes(id));
/** The day to which it is moved, also while that is on its way. */
export function dueOf(walk: Walk, id: string) {
  const act = pendingOf(walk.records, id).findLast(
    ({ what, does }: Act) => does === "edit" && what.did === "set" && what.column === "due",
  );
  return act?.what.did === "set" ? act.what.want : (taskIn(walk, id)?.due ?? undefined);
}
export function standingOf(walk: Walk, id: string, today: Day): Standing {
  const { records, owner, moved } = walk;
  const task = taskIn(walk, id);
  if (records.isMissing(id) || task?.trashed_at) return "deleted";
  const isUnsure =
    pendingOf(walk.records, id).some((act) => act.isUnsure) ||
    records
      .open(id)
      .some((at) => ["unknown", "refused", "conflict"].includes(records.cell(at).state ?? ""));
  if (isUnsure) return "unsaved";
  if (!task) return "open";
  if (task.finished_at) return "done";
  if (owner && (task.owner ?? undefined) !== owner) return "given";
  const due = dueOf(walk, id);
  return due && (due > today || due === moved[id]) ? "later" : "open";
}
/** Whether somebody else was first, so that there is nothing left to do here. */
export function isPassed(walk: Walk, id: string, today: Day, me: string) {
  const standing = standingOf(walk, id, today);
  if (standing === "open" || standing === "unsaved" || walk.own[id] || walk.moved[id]) return false;
  if (standing === "done") {
    const by = taskIn(walk, id)?.finished_by;
    return !!by && by !== me;
  }
  return !walk.records.acts().some(({ what }) => idsOf(what).includes(id));
}

/** Go to this place. Between here and there nobody is skipped, and from there on `isPast` ones are. */
export function goTo(walk: Walk, to: number, isPast: (id: string) => boolean): Walk {
  const by = to < walk.at ? -1 : 1;
  const passed: string[] = [];
  let at = to;
  while (walk.ids[at] !== undefined && isPast(walk.ids[at]!)) {
    passed.push(walk.ids[at]!);
    at += by;
  }
  // Before the first one is nothing, so they stay where they are.
  if (at < 0) return { ...walk, passed };
  return { ...walk, at: Math.min(at, walk.ids.length), passed };
}
/** Go to the one that they chose, whatever became of it. */
export const jumpTo = (walk: Walk, at: number): Walk => ({ ...walk, at, passed: [] });

/** Whether a record of this kind has a next step, which is one of its open tasks. */
const hasSteps: Record<RecordKind, boolean> = { company: false, contact: false, deal: true };
/** The records of a task that can be left without a next step. */
export const stepsOf = (task: TaskData | undefined) =>
  (task?.about ?? []).filter(({ kind }) => hasPage(kind) && hasSteps[kind]);

/** The record beside a task: the first one that is not in the trash. */
export function besideOf(walk: Walk, id: string): { kind: RecordKind; id: string } | undefined {
  const all = (taskIn(walk, id)?.about ?? []).filter(({ kind }) => hasPage(kind));
  const isThere = (one: string) =>
    !walk.records.get(one)?.trashed_at && !walk.records.isMissing(one);
  return (all.find((one) => isThere(one.id)) ?? all[0]) as
    | { kind: RecordKind; id: string }
    | undefined;
}

const names: [Standing, string][] = [
  ["done", "done"],
  ["later", "moved to later"],
  ["open", "still open"],
  ["given", "with somebody else"],
  ["deleted", "deleted"],
  ["unsaved", "not saved"],
];
/** "3 done, 1 moved to later", without what is none. */
export function sumOf(all: Standing[]) {
  return names
    .map(([standing, name]) => [all.filter((one) => one === standing).length, name] as const)
    .filter(([count]) => count)
    .map(([count, name]) => `${count.toLocaleString("en")} ${name}`)
    .join(", ");
}
