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

const of = (owner: string | undefined): NonNullable<Query["where"]> =>
  owner ? [{ field: "owner", is: "is", value: owner }] : [];
/** What is not done yet: the earliest day first, and of one day the one that was added first. */
export const openTasks = (owner?: string): Query => ({
  ...{ kind: "task", by_day: true },
  where: [{ field: "finished_at", is: "empty" }, ...of(owner)],
  sort: [{ field: "due" }, { field: "created_at" }],
});
/** What is done, and the last one that somebody finished first. */
export const doneTasks = (owner?: string): Query => ({
  kind: "task",
  where: [{ field: "finished_at", is: "filled" }, ...of(owner)],
  sort: [{ field: "finished_at", descending: true }],
});
/** Only how many these are. */
export const countOf = ({ kind, where }: Query): Query => ({
  ...{ kind, count_only: true },
  ...(where && { where }),
});
