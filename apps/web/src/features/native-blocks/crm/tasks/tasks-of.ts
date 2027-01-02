import type { Query, RecordData } from "@/sync/records/types";

/** What the records of a task say, as far as its line shows it. */
export type TaskData = RecordData & {
  title?: string | null;
  due?: string | null;
  owner?: string | null;
  about?: { kind: string; id: string }[] | null;
  finished_at?: string | null;
  finished_by?: string | null;
  added_by?: string | null;
  added_with?: string | null;
};
/** Those of the person who looks, or those of everyone and of nobody. */
export type Whose = "mine" | "all";

type Where = NonNullable<Query["where"]>;
const of = (owner: string | undefined): Where =>
  owner ? [{ field: "owner", is: "is", value: owner }] : [];
const [isOpen, isDone]: Where[] = [
  [{ field: "finished_at", is: "empty" }],
  [{ field: "finished_at", is: "filled" }],
];
const [byDay, byFinish]: NonNullable<Query["sort"]>[] = [
  [{ field: "due" }, { field: "created_at" }],
  [{ field: "finished_at", descending: true }],
];
/** What is not done yet: the earliest day first, and of one day the one that was added first. */
export const openTasks = (owner?: string): Query => ({
  ...{ kind: "task", by_day: true },
  where: [...isOpen!, ...of(owner)],
  sort: byDay!,
});
/** What is done, and the last one that somebody finished first. */
export const doneTasks = (owner?: string): Query => ({
  kind: "task",
  where: [...isDone!, ...of(owner)],
  sort: byFinish!,
});
/** So many stand in the overview of a record. */
export const FEW = 4;
/** On the page of a record. A company has those of its contacts and deals too, each of them once. */
const on = (id: string): Where => [{ field: "around", is: "is", value: id }];
export const openOn = (id: string): Query => ({
  ...{ kind: "task", where: [...isOpen!, ...on(id)], sort: byDay! },
});
/** The first ones and how many there are. The next ones are here when one of those is finished. */
export const fewOn = (id: string): Query => ({ ...openOn(id), limit: 2 * FEW });
export const doneOn = (id: string): Query => ({
  ...{ kind: "task", where: [...isDone!, ...on(id)], sort: byFinish! },
});
/** Only how many these are. */
export const countOf = ({ kind, where }: Query): Query => ({
  ...{ kind, count_only: true },
  ...(where && { where }),
});
