import { kinds } from "../../src/features/native-blocks/crm/kinds";
import type { Hands } from "../../src/lib/hands";
import { contactFields } from "../native-blocks/crm/contact-fields";
import { createRecords } from "../../src/sync/records/records";
import type {
  Added,
  Adding,
  EditField,
  Field,
  News,
  Problem,
  Query,
  RecordData,
  Requests,
} from "../../src/sync/records/types";

const about = { needed: false, made: false, operators: [] };
/** Some of the fields of a task, as the server describes them. */
export const taskFields: Field[] = [
  { field: "title", name: "Title", ...about, type: "text", longest: 400, lines: false },
  { field: "due", name: "Due", ...about, type: "date" },
  { field: "owner", name: "Owner", ...about, type: "person", edits: true },
  {
    ...{ field: "about", name: "About", ...about, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact", "deal"], most: 50 },
  },
  {
    ...{ field: "around", name: "Shown on", ...about, made: true, type: "link", kind: "record" },
    ...{ kinds: ["company", "contact", "deal"], most: 50 },
  },
  { field: "finished_at", name: "Finished", ...about, made: true, type: "moment" },
  { field: "finished_by", name: "Finished by", ...about, made: true, type: "person", edits: false },
] as Field[];

export type Task = {
  id: string;
  title: string;
  due?: string;
  owner?: string;
  about?: { kind: string; id: string }[];
  finished_at?: string;
  finished_by?: string;
  trashed_at?: string;
  added_by?: string | null;
  added_with?: string;
};
type OfCompany = RecordData & { company?: { id: string }; companies?: { id: string }[] };
type Kept = Task & { version: number; created_at: string };

/**
 * Tasks on a server that orders, counts and finishes them as the real one does, and one page that
 * shows them. `first` is the day of the workspace, until `dayIs` says another one.
 */
export function tasksOn(
  first: string,
  tasks: Task[],
  {
    others = [],
    people = [],
    fields = {},
    ...how
  }: {
    others?: RecordData[];
    people?: object[];
    hands?: Hands;
    /** What records of other kinds can say, where a page shows them. */
    fields?: Record<string, Field[]>;
  } = {},
) {
  let today = first;
  let revision = 1;
  let made = 0;
  const all = new Map<string, Kept>();
  const put = (task: Task) => {
    const before = all.get(task.id);
    const at = new Date(Date.UTC(2026, 0, 1, 0, 0, made++)).toISOString();
    const created_at = before?.created_at ?? at;
    all.set(task.id, {
      added_by: "nora",
      ...task,
      version: (before?.version ?? 0) + 1,
      created_at,
    });
  };
  tasks.forEach(put);
  const point = () => ({ revision, mark: `mark-${String(revision)}` });
  const given = ({ title, version, ...task }: Kept) =>
    ({ kind: "task", version, name: title, title, ...task }) as RecordData;
  /** The open tasks of a deal, the earliest day first. */
  const stepsOf = (deal: string) =>
    [...all.values()]
      .filter(({ about = [], finished_at, trashed_at }) => {
        return !finished_at && !trashed_at && about.some(({ id }) => id === deal);
      })
      .sort((one, other) =>
        `${one.due ?? "~"} ${one.created_at}` < `${other.due ?? "~"} ${other.created_at}` ? -1 : 1,
      );
  /** As the server says it: an open deal says its next step as well. */
  function told(record: RecordData): RecordData {
    if (record.kind !== "deal" || (record as { closed?: string }).closed) return record;
    const [step] = stepsOf(record.id);
    return step ? ({ ...record, next_step: { id: step.id } } as RecordData) : record;
  }
  const says = (deal: RecordData, field: string) =>
    field === "next_step"
      ? stepsOf(deal.id)[0]
      : (deal as unknown as Record<string, string | undefined>)[field];
  /** The deals that fit, in the order that a list or a board asks for. */
  function dealsOf({ kind, where = [], sort = [], search = "" }: Query) {
    if (kind !== undefined && kind !== "deal") return [];
    const fits = (deal: RecordData) =>
      deal.kind === "deal" &&
      !deal.trashed_at &&
      deal.name.toLowerCase().includes(search.toLowerCase()) &&
      where.every(({ field, is, value }) => {
        const said = says(deal, field) as string | { id: string } | undefined;
        const has = typeof said === "object" ? said.id : said;
        if (is === "empty" || is === "filled") return !has === (is === "empty");
        return [value].flat().includes(has!) === (is === "is");
      });
    const keyOf = (deal: RecordData, field: string) =>
      field === "next_step" ? (stepsOf(deal.id)[0]?.due ?? "~") : (says(deal, field) as string);
    return others.filter(fits).sort((one, other) => {
      for (const { field, descending } of sort) {
        const [a, b] = [keyOf(one, field), keyOf(other, field)];
        if (a !== b) return b === undefined || b === "~" || a < b !== descending ? -1 : 1;
      }
      return 0;
    });
  }
  const sums = { currency: "EUR", total: "0", expected: "0", without_rate: 0 };
  /** The tasks that these deals say as their next step, which come along with them. */
  const linkedTo = (deals: RecordData[]) => [
    ...others.map(told),
    ...deals.flatMap(({ id }) => stepsOf(id).slice(0, 1).map(given)),
  ];
  const asked: string[] = [];
  /** The records on whose page a task is: its own, and the companies of its contacts and deals. */
  const around = ({ about = [] }: Task) =>
    about.flatMap(({ id }) => {
      const one = others.find((other) => other.id === id) as OfCompany | undefined;
      const companies = one?.trashed_at ? [] : [one?.company, ...(one?.companies ?? [])];
      return [id, ...companies.flatMap((company) => company?.id ?? [])];
    });
  const before = new Map<string, Kept[]>();
  const answers = new Map<string, unknown>();
  /** What the history of a task says of what a colleague did. */
  const histories = new Map<string, unknown[]>();
  /** Every save of new ones, and every change of one, as it arrived. */
  const adds: { operation: string; all: Adding[] }[] = [];
  const edits: { id: string; edit: EditField[] }[] = [];
  let isMute = false;
  let refusesNew: Added | undefined;
  let isDeaf = false;
  let refuses: Problem | undefined;
  let held: (() => void)[] | undefined;
  /** What an answer says is from before it waits. */
  async function answer<T>(value: T) {
    if (held) await new Promise<void>((go) => held!.push(go));
    return isDeaf ? undefined : value;
  }
  function change(ids: string[], next: (task: Kept) => Task) {
    revision++;
    before.set(
      point().mark,
      ids.map((id) => all.get(id)!),
    );
    ids.forEach((id) => put(next(all.get(id)!)));
  }
  function order({ kind, where = [], sort = [], trash }: Query) {
    if (kind !== "task") return [];
    const fits = (task: Kept) =>
      !!task.trashed_at === !!trash &&
      where.every(({ field, is, value }) => {
        if (field === "around") return around(task).includes(value as string);
        const says = (task as Record<string, unknown>)[field];
        return is === "empty" ? says == null : is === "filled" ? says != null : says === value;
      });
    const by = (one: Kept, other: Kept) => {
      for (const { field, descending } of [...sort, { field: "id", descending: false }]) {
        const [a, b] = [one, other].map(
          (task) => (task as Record<string, unknown>)[field] as string | undefined,
        );
        if (a === b) continue;
        if (a == null || b == null) return a == null ? 1 : -1;
        return (a < b ? -1 : 1) * (descending ? -1 : 1);
      }
      return 0;
    };
    return [...all.values()].filter(fits).sort(by);
  }
  const nothing = () => Promise.resolve(undefined);
  const requests: Requests = {
    ...{ hits: nothing, column: nothing, similar: nothing },
    ...{ option: nothing, field: nothing, put: nothing, run: nothing },
    ...{
      keepRun: nothing,
      large: nothing,
      job: nothing,
      stopJob: nothing,
      trashedFields: nothing,
      countedFields: nothing,
      mentions: nothing,
      stays: nothing,
      subjects: nothing,
      erase: nothing,
    },
    board(query) {
      asked.push("board");
      const found = dealsOf({ ...query, kind: "deal" });
      const stages = ["new", "talks", "won", "lost"].map((stage) => {
        const ids = found.filter((deal) => says(deal, "stage") === stage).map(({ id }) => id);
        const isEnd = stage === "won" || stage === "lost";
        return {
          ...{ stage, count: ids.length, ids, sums, next: null },
          ...(isEnd && { ended: { all: ids.length, month: { count: ids.length, sums } } }),
        };
      });
      return answer({
        ...{ ...point(), linked: linkedTo(found), people: people as [], worth: {} },
        ...{ stages, records: found.map(told), lost_because: [], depends_on: ["deal"] },
        for_day: today,
      } as never);
    },
    history: ({ id }) =>
      answer({
        entries: (id && histories.get(id)) || [],
        next: null,
        ...{ linked: [], people: people as [], depends_on: [] },
      } as never),
    async change(operation, records) {
      asked.push("change");
      if (refuses) return answer({ problem: refuses });
      if (!answers.has(operation)) {
        const isOther = records.some(({ id, edit }) => {
          const now = all.get(id)! as Kept & Record<string, unknown>;
          return edit.some(
            ({ field, saw, want }) =>
              ![saw ?? null, want ?? null].includes((now[field] ?? null) as string | null),
          );
        });
        if (isOther) return answer({ problem: "changed" as const });
        const wants = new Map(
          records.map(({ id, edit }) => [
            id,
            Object.fromEntries(edit.map(({ field, want }) => [field, want ?? undefined])),
          ]),
        );
        change(
          records.map(({ id }) => id),
          (task) => ({ ...task, ...wants.get(task.id) }),
        );
        answers.set(operation, point());
      }
      return answer(answers.get(operation) as { revision: number; mark: string });
    },
    save(operation, _, id, edit) {
      edits.push({ id, edit });
      if (refuses) return answer({ problem: refuses });
      if (!answers.has(operation)) {
        const now = all.get(id)! as Kept & Record<string, unknown>;
        // As on the server, a task in the trash and a value that is another one now refuse all of it.
        const says = (value: unknown) => JSON.stringify(value || null);
        const isOther = edit.some(
          ({ field, saw, want }) =>
            field !== "about" && ![says(saw), says(want)].includes(says(now[field])),
        );
        if (now.trashed_at) return answer({ problem: "trashed" as const });
        if (isOther) return answer({ problem: "changed" as const });
        change([id], (task) =>
          edit.reduce<Task>((task, { field, saw, want }) => {
            // What a task is about is changed one by one.
            const one = (want ?? saw) as { kind: string; id: string };
            const others = (task.about ?? []).filter(({ id }) => id !== one?.id);
            if (field === "about") return { ...task, about: want ? [...others, one] : others };
            const { [field]: _, ...rest } = task as Task & Record<string, unknown>;
            return (want ? { ...rest, [field]: want } : rest) as Task;
          }, task),
        );
        answers.set(operation, { ...point(), version: all.get(id)!.version });
      }
      return answer(answers.get(operation) as { version: number });
    },
    add(operation, ones) {
      adds.push({ operation, all: ones });
      if (refusesNew) return answer(refusesNew);
      if (!answers.has(operation)) {
        revision++;
        ones.forEach(({ id, add }) => put({ owner: "nora", ...add, id } as Task));
        answers.set(operation, { also: [], ...point() });
      }
      return answer(answers.get(operation) as Added);
    },
    list(query) {
      if (query.kind === "deal" && !query.any) {
        asked.push("list deals");
        const found = dealsOf(query);
        return answer({
          ...{ ...point(), records: found.map(told), count: found.length, next: null, sums },
          ...{ linked: linkedTo(found), people: people as [], worth: {}, depends_on: ["deal"] },
        } as never);
      }
      if (query.kind !== "task") {
        asked.push(`find ${query.kind}`);
        const has = (name: string, text: unknown) =>
          name.toLowerCase().includes(String(text).toLowerCase());
        const records = others.filter(
          ({ kind, name }) =>
            kind === query.kind &&
            has(name, query.search ?? "") &&
            (!query.any || query.any.some(({ value }) => has(name, value))),
        );
        return isMute
          ? nothing()
          : answer({
              ...{ ...point(), records, count: records.length, next: null, linked: [] },
              ...{ people: people as [], depends_on: [query.kind] },
            });
      }
      const found = order(query);
      asked.push(query.count_only ? "count" : "list");
      const dues = found.map(({ due }) => due);
      const [shown, count] = [
        query.count_only ? [] : found.slice(0, query.limit ?? 50),
        found.length,
      ];
      const linked = new Set(shown.flatMap(({ about = [] }) => about.map(({ id }) => id)));
      return answer({
        ...{ ...point(), count, records: shown.map(given), depends_on: [query.kind] },
        ...{ linked: others.filter(({ id }) => linked.has(id)).map(told), people: people as [] },
        next: count > shown.length && shown.length ? String(shown.length) : null,
        ...(query.by_day && {
          for_day: today,
          days: {
            before: dues.filter((due) => due && due < today).length,
            today: dues.filter((due) => due === today).length,
            after: dues.filter((due) => due && due > today).length,
            without: dues.filter((due) => !due).length,
          },
        }),
      });
    },
    ids(query, cursor) {
      asked.push("ids");
      const ids = order(query).map(({ id }) => id);
      return answer({
        ...point(),
        ids: ids.slice(Number(cursor)),
        next: null,
        depends_on: ["task"],
        ...(query.by_day && { for_day: today }),
      });
    },
    read(ids) {
      asked.push("read");
      const records = [...[...all.values()].map(given), ...others.map(told)];
      return answer({
        ...{ ...point(), records: records.filter(({ id }) => ids.includes(id)) },
        ...{ linked: others.map(told), people: people as [] },
      });
    },
    move(operation, records, to) {
      asked.push(to);
      if (refuses) return answer({ problem: refuses });
      if (!answers.has(operation)) {
        const ids = records.map(({ id }) => id);
        const isDone = (id: string) => !!all.get(id)!.finished_at;
        const others = ids.filter((id) =>
          to === "done" ? !isDone(id) : to === "open" ? isDone(id) : true,
        );
        if (others.length)
          change(others, ({ finished_at, finished_by, trashed_at, ...task }) => {
            const now = new Date().toISOString();
            if (to === "done") return { ...task, finished_at: now, finished_by: "nora" };
            if (to === "open") return task;
            const done = {
              ...(finished_at && { finished_at }),
              ...(finished_by && { finished_by }),
            };
            return { ...task, ...done, ...(to === "trash" && { trashed_at: trashed_at ?? now }) };
          });
        const saved = ids.map((id) => ({
          ...{ id, version: all.get(id)!.version, isChanged: others.includes(id) },
        }));
        const hasStep = (deal: string) =>
          [...all.values()].some(
            ({ about = [], finished_at, trashed_at }) =>
              !finished_at && !trashed_at && about.some(({ id }) => id === deal),
          );
        const deals = others.flatMap((id) => all.get(id)!.about ?? []);
        const leaves =
          to === "done"
            ? [...new Set(deals.flatMap(({ kind, id }) => (kind === "deal" ? id : [])))]
                .filter((id) => !hasStep(id))
                .sort()
            : [];
        answers.set(operation, { taken: [], saved, leaves, ...(others.length && point()) });
      }
      return answer(answers.get(operation) as { taken: [] });
    },
    undo(operation, id) {
      asked.push("undo");
      if (!answers.has(operation)) {
        const was = before.get(id)!;
        change(
          was.map((task) => task.id),
          (task) => was.find((one) => one.id === task.id)!,
        );
        before.set(operation, before.get(point().mark)!);
        answers.set(operation, {
          ...{ ...point(), undo: operation, change: operation, changes: 1, records: 1, left: 0 },
          ...{ stayed: [], stayed_count: 0, options: [], linked: [], people: [] },
        });
      }
      return answer(answers.get(operation) as never);
    },
    fields: (kind) =>
      Promise.resolve({ task: taskFields, contact: contactFields, ...fields }[kind] ?? []),
  };
  const records = createRecords(kinds, requests, {
    ...{ restored: () => {}, unsaved: () => {} },
    ...how,
  });
  return {
    ...{ records, asked, all, adds, edits },
    /** Another day began on the clock of the server. */
    dayIs: (next: string) => void (today = next),
    /** What a colleague does. The page hears of it with the next news. */
    other(id: string, next: Partial<Task>, by?: object) {
      change([id], (task) => ({ ...task, ...next }));
      if (!by) return;
      const fields = Object.keys(next).map((field) => ({ field }));
      const what = next.trashed_at ? "deleted" : "edited";
      const entry = { entry: "change", what, record_id: id, kind: "task", person: by, fields };
      histories.set(id, [entry, ...(histories.get(id) ?? [])]);
    },
    /** Somebody changes another record, such as the company of a contact. */
    otherRecord(id: string, next: object) {
      revision++;
      const at = others.findIndex((one) => one.id === id);
      others[at] = { ...others[at]!, ...next, version: others[at]!.version + 1 };
    },
    add(task: Task) {
      revision++;
      put(task);
    },
    news() {
      const changed = [...[...all.values()].map(({ id }) => ({ kind: "task", id })), ...others];
      records.hear(records.point(), { ...point(), known: true, changed, many: [] } as News);
    },
    /** No search for a record gets an answer. */
    mute: (is: boolean) => void (isMute = is),
    refuseNew: (answer?: Added) => void (refusesNew = answer),
    deaf: (is: boolean) => void (isDeaf = is),
    refuse: (problem?: Problem) => void (refuses = problem),
    hold: () => void (held = []),
    release() {
      const those = held ?? [];
      held = undefined;
      those.forEach((go) => go());
    },
  };
}

/** Those that are open and those that are done, as the page asks for them. */
export const openTasks: Query = {
  ...{ kind: "task", by_day: true, where: [{ field: "finished_at", is: "empty" }] },
  sort: [{ field: "due" }, { field: "created_at" }],
};
export const doneTasks: Query = {
  ...{ kind: "task", where: [{ field: "finished_at", is: "filled" }] },
  sort: [{ field: "finished_at", descending: true }],
};
