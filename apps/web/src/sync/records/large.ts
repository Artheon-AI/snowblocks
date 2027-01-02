import { readMoney } from "@/lib/amounts";
import type { Act, Filter, Setting } from "./act";
import { valueFrom } from "./columns";
import type { At } from "./edits";
import type { Rows } from "./finishing";
import { hasEnded, type Jobs } from "./jobs";
import type { Move } from "./moves";
import type { Did } from "./steps";
import type { Column, Job, Large, Problem, RecordData, Requests } from "./types";
import type { OwnJobs } from "./undos";

type Values = NonNullable<Large["set"]>;
/**
 * What the server sets in every record so that this cell says it. Nothing where that would take
 * away more than the cell shows: the other values beside the main one, or links to the trash.
 */
export function valuesOf(of: Column, want: string): Values | undefined {
  if (of.part)
    // It is about the main link, and the server finds that only where one is the main one.
    return of.through !== of.of && of.part.type === "text"
      ? { [of.part.field]: valueFrom(of.part, want) }
      : undefined;
  if (of.of || (of.isAll && of.is.type === "link")) return undefined;
  const edits = of.edit({} as RecordData, want);
  const all = of.fields.map((field) => {
    const own = edits.filter((edit) => edit.field === field).map((edit) => edit.want);
    return [field, of.isAll ? own : (own[0] ?? null)] as const;
  });
  // Without a currency each amount keeps its own.
  const typed = of.is.type === "money" ? readMoney(want) : "";
  const isBare = typeof typed === "object" && !typed.currency;
  return Object.fromEntries(
    all.map(([field, value]) => [
      field,
      isBare && value && typeof value === "object" && "currency" in value
        ? { ...value, currency: null }
        : value,
    ]),
  );
}

/** What a message says of one that this page did not begin, or began before a reload. */
const whatOf = ({ kind, fields, total }: Job): Extract<Did, { did: "large" }> => ({
  ...{ did: "large", kind, fields, records: total },
});
export const stateOf = (job: Job): Act["state"] =>
  !hasEnded(job) ? "doing" : job.state === "done" ? "done" : "stopped";

/** Changes of more records than one save takes, which the server goes on with when nobody looks. */
export function createLarge({
  requests,
  jobs,
  own,
  me,
  all,
  edits,
  rows,
  isGone,
  begin,
  set,
  drop,
  ask,
  finishUndo,
  steps,
  made,
  over,
}: {
  requests: Pick<Requests, "large">;
  jobs: Jobs;
  /** Those of which a message stands, also after a reload. */
  own: OwnJobs;
  /** The account of this person. */
  me: string;
  all: () => Act[];
  edits: { finish: (id: string) => void; settled: (id: string) => Promise<void> };
  rows: Pick<Rows, "settle">;
  isGone: (at: Pick<At, "kind" | "column">, anew?: boolean) => Promise<boolean>;
  begin: (act: Act) => Act;
  set: (id: string, change: Partial<Act>) => void;
  drop: (id: string) => void;
  ask: <T>(act: Act, request: () => Promise<T | undefined>) => Promise<T | undefined>;
  /** Learn what an undo left as it was. */
  finishUndo: (act: Act) => void;
  steps: {
    add: (id: string, what: Did) => void;
    ended: (id: string, change?: string) => void;
    dropped: (id: string) => void;
  };
  made: () => void;
  /** Nothing more of it changes. */
  over: () => void;
}) {
  /** What was asked for and refused because other records fit by now. */
  const asked = new Map<string, { what: Large; ids: string[] }>();

  /** Stay with one until it has ended. */
  async function follow(act: Act, job: Job) {
    const isAgain = act.isAgain ? "again" : "";
    if (job.account_id === me) own.set(job.id, isAgain);
    jobs.take(job);
    const leave = jobs.follow(job.id);
    const last = await jobs.ended(job.id);
    leave();
    if (!all().some(({ id }) => id === act.id)) return;
    // Nobody can say any more what became of it.
    if (!last) {
      own.delete(job.id);
      return drop(act.id);
    }
    if (act.does === "undo") return finishUndo(act);
    // An option can go, and a form can change more, without any record that is different.
    const isMore = act.what.did === "field" || (last.state === "done" && !!last.option_ids?.length);
    if (!last.changed && !isMore) steps.dropped(act.id);
    set(act.id, { state: stateOf(last) });
    if (act.does === "delete") rows.settle(job.kind);
    over();
  }

  async function start(
    { does }: Pick<Act, "does">,
    { what, ids }: { what: Large; ids: string[] },
    { saved, refused }: Setting = {},
    at?: Pick<At, "kind" | "column">,
  ) {
    const id = crypto.randomUUID();
    const { kind, set: values = {}, count } = what;
    const fields = Object.keys(values);
    const about: Did = { did: "large", kind, fields, records: count ?? ids.length };
    const act = begin({ id, does, what: about, state: "waiting" });
    steps.add(id, about);
    // Their own rows stay as they are while the values change. Those in the trash go.
    if (does === "edit") made();
    ids.forEach(edits.finish);
    await Promise.all(ids.map(edits.settled));
    const refuse = (problem: Problem) => {
      steps.ended(id);
      if (refused?.(problem)) drop(id);
      else set(id, { state: "refused", problem });
    };
    if (at && (await isGone(at))) return refuse("field_gone");
    const answer = await ask(act, () => requests.large(id, what));
    if (!answer) return;
    if ("problem" in answer) {
      const { problem, records } = answer;
      if (problem === "count_changed" && records !== undefined) {
        asked.set(id, { what: { ...what, count: records }, ids });
        steps.ended(id);
        saved?.();
        return set(id, { state: "refused", problem, fits: records });
      }
      if (problem === "field_unknown") return refuse("field_gone");
      if (problem === "option_unknown") return refuse("removed");
      if (problem !== "invalid_request") return refuse(problem);
      return refuse(at && (await isGone(at, true)) ? "field_gone" : "invalid");
    }
    const change = answer.run ?? answer.mark ?? undefined;
    set(id, { state: stateOf(answer), job: answer, ...(change && { change }) });
    saved?.();
    steps.ended(id, change);
    await follow(act, answer);
  }

  /** Show one that this person began elsewhere, or before a reload. */
  function adopt(job: Job) {
    if (all().some((act) => act.job?.id === job.id)) return;
    const { run, undoes } = job;
    const id = run ?? job.id;
    const act: Act = {
      ...{ id, what: whatOf(job), job, state: "doing" },
      does: undoes ? "undo" : job.fields.length ? "edit" : "delete",
      ...(undoes ? { target: undoes } : run && { change: run }),
      ...(own.get(job.id) === "again" && { isAgain: true }),
    };
    void follow(begin(act), job);
  }
  /** Those that are read, so that two answers do not show one of them twice. */
  const reading = new Set<string>();
  async function learn(id: string) {
    if (reading.has(id)) return;
    reading.add(id);
    const answer = await jobs.ask(id);
    reading.delete(id);
    if (answer) adopt(answer);
    else if (answer === null) own.delete(id);
  }

  return {
    /** Say this in one cell of all of them. */
    set(
      ids: string[],
      { kind, column, of }: Pick<At, "kind" | "column"> & { of: Column | undefined },
      want: string,
      { filter, ...how }: Setting = {},
    ) {
      const values = of && valuesOf(of, want);
      if (!values) return void how.refused?.(of ? "too_many" : "field_gone");
      const what = { kind, ...chosen(ids, filter), set: values };
      void start({ does: "edit" }, { what, ids }, how, { kind, column });
    },
    /** The same for a column of a board, with what somebody said beside it. */
    move({ ids, kind, column, to, also, filter }: Move) {
      const what = { kind, ...chosen(ids, filter), set: { ...also, [column]: to } };
      void start({ does: "edit" }, { what, ids });
    },
    trash(ids: string[], kind: string, filter?: Filter) {
      const what = { kind, ...chosen(ids, filter), trash: true };
      void start({ does: "delete" }, { what, ids });
    },
    /** Do it with those that fit by now. */
    again(id: string) {
      const last = asked.get(id);
      const act = all().find((one) => one.id === id);
      asked.delete(id);
      drop(id);
      if (last && act) void start(act, last);
    },
    follow,
    /** The server said how far this one is. */
    progressed(job: Job) {
      for (const act of all()) if (act.job?.id === job.id) set(act.id, { job });
    },
    /** Whoever closed the message of one that has ended does not see it again. */
    closed(id: string) {
      const job = all().find((act) => act.id === id)?.job;
      if (job && hasEnded(job)) own.delete(job.id);
    },
    /** Another window closed some of them. */
    closedElsewhere() {
      for (const { id, job } of all())
        if (job && hasEnded(job) && job.account_id === me && own.get(job.id) === undefined)
          drop(id);
    },
    /** Show those of this person that this page does not know yet. */
    find() {
      // One that was just begun is not known by its job before the answer is here.
      const isBeginning = all().some(
        ({ state, job, does, what }) =>
          !job &&
          state !== "refused" &&
          state !== "done" &&
          (does === "undo" || what.did === "large"),
      );
      const known = new Set(all().flatMap(({ job }) => job?.id ?? []));
      const mine = isBeginning
        ? []
        : jobs
            .live()
            .filter((one) => one.account_id === me)
            .map(({ id }) => id);
      for (const id of new Set([...own.keys(), ...mine])) if (!known.has(id)) void learn(id);
    },
    restored() {
      asked.clear();
      own.clear();
    },
  };
}
const chosen = (ids: string[], filter: Filter | undefined) => ({
  ...(filter ? { where: [], ...filter } : { ids }),
  count: ids.length,
});
