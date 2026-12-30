import type {
  CardPlace,
  EditField,
  Field,
  Problem,
  Putting,
  PutProblem,
  Query,
  RecordData,
} from "../../src/sync/records/types";

export type Deal = RecordData & { stage: string };
type By = PutProblem["changed"];
const option = (id: string, name: string, means?: string) => ({
  ...{ id, name, colour: "blue" as const },
  ...(means && { means }),
});
export const stageField = {
  ...{ field: "stage", name: "Stage", needed: true, made: false, operators: [], type: "choice" },
  options: [
    option("new", "New"),
    option("talks", "Talks"),
    option("offer", "Offer"),
    option("won", "Won", "won"),
    option("lost", "Lost", "lost"),
  ],
} as Field;
const sums = { currency: "EUR", total: "0", expected: "0", without_rate: 0 };

/** A server with the cards of a board, that decides about a drop as the real one does. */
export function pipeline(columns: Record<string, string[]>) {
  let revision = 1;
  const deals = new Map<string, Deal>();
  const answers = new Map<string, unknown>();
  /** Take back a change, but for what somebody else did with a card since. Gives those. */
  const back = new Map<string, () => string[]>();
  /** Who put a card where it is. */
  const authors = new Map<string, By>();
  /** The bodies of all saves that arrived. */
  const asked: Putting[][] = [];
  /** The saves that asked what all of it is worth together. */
  const summed: Putting[][] = [];
  let mode: "on" | "off" | "deaf" = "on";
  const gone = new Set<string>();
  for (const [stage, ids] of Object.entries(columns))
    for (const id of ids)
      deals.set(id, { kind: "deal", id, version: 1, name: id.toUpperCase(), stage });
  const point = () => ({ revision, mark: `mark-${String(revision)}` });
  const answer = <T>(value: T) => Promise.resolve(mode === "off" ? undefined : value);
  const beside = (id: string): CardPlace | undefined => {
    const ids = columns[deals.get(id)!.stage]!;
    const at = ids.indexOf(id);
    if (at > 0) return { below: ids[at - 1]! };
    return ids[1] ? { above: ids[1] } : undefined;
  };
  function to(id: string, stage: string, place: CardPlace | undefined, by: By) {
    const deal = deals.get(id)!;
    if (deal.stage !== stage) {
      deals.set(id, { ...deal, stage, version: deal.version + 1 });
      authors.set(id, by);
    }
    for (const [name, ids] of Object.entries(columns))
      columns[name] = ids.filter((one) => one !== id);
    const ids = columns[stage]!;
    const at = place ? ids.indexOf("below" in place ? place.below : place.above) : -1;
    columns[stage] = at < 0 ? [id, ...ids] : ids.toSpliced("below" in place! ? at + 1 : at, 0, id);
  }
  const person = (name: string): By => ({ at: "", person: { name, username: name } }) as By;
  const requests = {
    board: (query: Query) => {
      const shown = (id: string) =>
        deals.has(id) &&
        (query.where ?? []).every(
          ({ field, is, value }) => is === "is_not" || String(deals.get(id)![field]) === value,
        );
      const stages = Object.entries(columns)
        .filter(([stage]) => !gone.has(stage))
        .map(([stage, all]) => {
          const ids = all.filter(shown);
          return { stage, sums, count: ids.length, ids, next: null };
        });
      const nobody = { linked: [], people: [], worth: {}, lost_because: [] };
      const records = [...deals.values()];
      return answer({ ...point(), ...nobody, stages, records, depends_on: ["deal"] });
    },
    read: (ids: string[]) =>
      answer({
        ...{ ...point(), linked: [], people: [] },
        records: ids.flatMap((id) => deals.get(id) ?? []),
      }),
    put(operation: string, all: Putting[], worth?: boolean) {
      if (mode === "off") return Promise.resolve(undefined);
      asked.push(all);
      if (worth) summed.push(all);
      if (!answers.has(operation)) {
        const problems = all.flatMap(({ id, edit }, at): PutProblem[] => {
          const about = { at, id, kind: "deal", field: "stage" };
          const deal = deals.get(id);
          if (!deal) return [{ ...about, reason: "missing" }];
          const [{ saw, want }, ...more] = edit as [EditField, ...EditField[]];
          if (gone.has(want as string)) return [{ ...about, reason: "removed" }];
          const other = more.find((one) => (deal[one.field] ?? null) !== one.saw);
          if (other)
            return [{ ...about, field: other.field, reason: "changed", saved: deal[other.field] }];
          return deal.stage === saw || deal.stage === want
            ? []
            : [
                {
                  ...about,
                  reason: "changed",
                  saved: deal.stage,
                  changed: authors.get(id) ?? null,
                },
              ];
        });
        if (problems.length) {
          const problem: Problem = "records_refused" as Problem;
          answers.set(operation, { problem, problems });
        } else {
          const before = all.map(({ id }) => ({ id, was: deals.get(id)!.stage, at: beside(id) }));
          // Without a place each goes on top, so the first one comes last.
          const inTurn = all[0]?.place ? all : all.toReversed();
          inTurn.forEach(({ id, edit, place }) =>
            to(id, edit[0]!.want as string, place, person("me")),
          );
          for (const { id, edit } of all)
            for (const { field, want } of edit.slice(1))
              deals.set(id, { ...deals.get(id)!, [field]: want });
          revision++;
          back.set(point().mark, () => {
            const moved = before.filter(({ id, was }) => was !== edit(all, id));
            const isThere = ({ id }: { id: string }) => deals.get(id)?.stage === edit(all, id);
            moved.filter(isThere).forEach(({ id, was, at }) => to(id, was, at, person("me")));
            return moved.filter((one) => !isThere(one)).map(({ id }) => id);
          });
          const records = before.map(({ id, at }) => ({
            ...{ id, version: deals.get(id)!.version },
            ...(at && { stood: at }),
          }));
          answers.set(operation, { ...point(), records, ...(worth && { sums }) });
        }
      }
      return Promise.resolve(mode === "deaf" ? undefined : (answers.get(operation) as never));
    },
    undo(operation: string, id: string) {
      if (mode === "off") return Promise.resolve(undefined);
      const others = back.get(id)!();
      revision++;
      const stayed = others.map((one) => ({ kind: "deal", id: one, field: "stage" }));
      const count = { changes: 1, records: 1, left: 0, stayed, stayed_count: stayed.length };
      return answer({ undo: operation, ...count, ...point(), linked: [], people: [] });
    },
  };
  return {
    ...{ requests, asked, summed, columns, point },
    deal: (id: string) => deals.get(id),
    /** Without it nobody answers. A deaf one saves, and its answers get lost. */
    is: (now: typeof mode) => void (mode = now),
    /** Somebody else moves a card. */
    other(name: string, id: string, stage: string, place?: CardPlace) {
      to(id, stage, place, person(name));
      revision++;
    },
    /** Somebody else says something else of it. */
    says(id: string, field: string, value: unknown) {
      const deal = deals.get(id)!;
      deals.set(id, { ...deal, [field]: value, version: deal.version + 1 });
      revision++;
    },
    /** The team removes a stage, and its cards go to another one. */
    remove(stage: string, into: string) {
      gone.add(stage);
      for (const id of columns[stage] ?? []) to(id, into, undefined, person("nora"));
      revision++;
    },
    erase(id: string) {
      deals.delete(id);
      for (const [name, ids] of Object.entries(columns))
        columns[name] = ids.filter((one) => one !== id);
      revision++;
    },
  };
}
const edit = (all: Putting[], id: string) => all.find((one) => one.id === id)?.edit[0]?.want;
