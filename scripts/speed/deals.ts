import { ask, host, measure, report, pick, save, type Context } from "./asking.ts";

// What people do with deals during the load: the board in its own order, in another one and with a
// search, cards that move, and the lists that say what deals are worth.

/** One request, or those of one page, with what the numbers call it. */
export type Request = { called: string; work: () => Promise<unknown> };

type Stage = { stage: string; count: number; ids: string[]; next: string | null; ended?: object };
type Board = {
  stages: Stage[];
  records: { id: string; company?: { id: string } }[];
  lost_because: { reason: string }[];
};
type Page = { ids: string[]; next: string | null };
type Moving = { id: string; from: string; place?: { below: string } };

const board = (who: Context, asks: object = {}) => ask<Board>(who, "crm/pipeline", asks);
/** As a page asks for a list. */
const list = (who: Context, asks: object) =>
  ask(who, "records/list", { ...asks, worth: true, runs: true });

/** The column that a deal ends in when it is lost, and why the first of those was. */
export async function lostOf(who: Context) {
  const { stages, lost_because } = await board(who);
  return { stage: stages.at(-1)!.stage, lost_because: lost_because[0]!.reason };
}

/** Every card of an open column. */
async function cards(who: Context, { stage, ids, next }: Stage) {
  const all = [...ids];
  for (let cursor = next; cursor;) {
    const page: Page = await ask(who, "crm/pipeline/stage", { stage, cursor });
    all.push(...page.ids);
    cursor = page.next;
  }
  return all;
}

/** What to ask for, once somebody has seen the board. */
export async function dealRequests(people: Context[]) {
  const { stages, records } = await board(people[0]!);
  const open = stages.filter(({ ended }) => !ended);
  const ended = stages.filter((one) => one.ended).map(({ stage }) => stage);
  const [large, ...others] = open as [Stage, ...Stage[]];
  const column = await cards(people[0]!, large);
  if (column.length !== large.count) throw new Error("The first column has another length.");
  const inOthers = await Promise.all(
    others.map(async (one) => (await cards(people[0]!, one)).map((id) => [id, one.stage] as const)),
  );
  const here = inOthers.flat();
  const companies = records.flatMap(({ company }) => company?.id ?? []);
  const owner = String((people[0]!.workspace["actor"] as { account_id: string }).account_id);

  const desc = (field: string) => [{ field, descending: true }];
  const asc = (field: string) => [{ field, descending: false }];
  const where = (field: string, is: string, value: unknown) => [{ field, is, value }];
  const isOpen = where("stage", "is_not", ended);
  const boards = Object.entries({
    "by value, worth over 5,000": {
      sort: desc("value"),
      where: where("value", "more_than", "5000"),
    },
    "by expected close, 30 days": {
      sort: asc("expected_close"),
      where: where("expected_close", "in_next", 30),
    },
    "by days in stage, no owner": {
      sort: desc("days_in_stage"),
      where: where("owner", "empty", null),
    },
    "by name, somebody's": { sort: asc("name"), where: where("owner", "is", [owner]) },
  });
  // The Pipeline tab also asks to leave out closed stages. The server
  // applies that condition only to the open columns.
  const inView = boards.map(
    ([called, query]) => [called, { ...query, where: [...isOpen, ...query.where] }] as const,
  );
  const words = ["pilot", "nora", "capek", "north", "no", "stone", "second site", "zzzz"];
  const tables = Object.entries({
    "value more than 5,000": { where: where("value", "more_than", "5000") },
    "by value, last first": { sort: desc("value") },
    "by days in stage, last first": { sort: desc("days_in_stage") },
    "open, by expected close": { sort: asc("expected_close"), where: isOpen },
    "open, by days in stage": { sort: desc("days_in_stage"), where: isOpen },
  });
  const companyTables = Object.entries({
    "by name": {},
    "by open_deals, last first": { sort: desc("open_deals") },
    "open_deals more than 5,000": { where: where("open_deals", "more_than", "5000") },
  });

  // A card comes into the large column at a place, and later goes back without one, so each column
  // keeps its size, and each second move is of one kind.
  const away: Moving[] = [];
  const move = (): Request => {
    const back = away.shift();
    const who = pick(people);
    if (back) {
      const edit = [{ field: "stage", saw: large.stage, want: back.from }];
      const work = async () => {
        await save(who, [{ kind: "deal", id: back.id, edit }]);
        here.push([back.id, back.from]);
      };
      return { called: "without a place", work };
    }
    // Nobody else moves it meanwhile.
    const [[id, from]] = here.splice(Math.floor(Math.random() * here.length), 1) as [
      readonly [string, string],
    ];
    const edit = [{ field: "stage", saw: from, want: large.stage }];
    const place = { below: pick(column) };
    const work = async () => {
      await save(who, [{ kind: "deal", id, edit, place }]);
      away.push({ id, from });
    };
    return { called: "to a place among 2,000", work };
  };
  const some =
    (all: [string, object][], ask: (who: Context, asks: object) => Promise<unknown>) =>
    (): Request => {
      const [called, asks] = pick(all);
      return { called, work: () => ask(pick(people), asks) };
    };
  return {
    async alone() {
      let met = await measure("Board, own order", 100, () => board(people[0]!));
      for (const [called, query] of boards)
        if (!(await measure(`Board, ${called}`, 100, () => board(people[0]!, query)))) met = false;
      if (!(await measure("Pipeline, own order", 100, () => board(people[0]!, { where: isOpen }))))
        met = false;
      for (const [called, query] of inView)
        if (!(await measure(`Pipeline, ${called}`, 100, () => board(people[0]!, query))))
          met = false;
      if (
        !(await measure("Board with a search", 150, () =>
          board(people[0]!, { where: isOpen, search: "pilot" }),
        ))
      )
        met = false;
      if (!(await measure("Move a card", 50, () => move().work()))) met = false;
      return met;
    },
    board: (): Request => ({ called: "", work: () => board(pick(people)) }),
    ordered: some(boards, board),
    sought: some(
      words.map((search) => [`“${search}”`, { search }]),
      board,
    ),
    move,
    deals: some(tables, (who, asks) => list(who, { kind: "deal", ...asks })),
    companies: some(companyTables, (who, asks) => list(who, { kind: "company", ...asks })),
    /** What the page of a company asks for at once. It is there with the last answer. */
    company: (): Request => {
      const [who, id] = [pick(people), pick(companies)];
      const its = where("company", "is", id);
      const work = () =>
        Promise.all([
          ask(who, "records/read", { ids: [id], worth: true, runs: true }),
          list(who, { kind: "deal", where: [...its, ...isOpen], sort: asc("expected_close") }),
          list(who, {
            ...{ kind: "deal", sort: desc("closed") },
            where: [...its, ...where("stage", "is", ended)],
          }),
          list(who, { kind: "contact", where: where("companies", "is", id) }),
          ask(who, "records/history", { id }),
        ]);
      return { called: "", work };
    },
  };
}

/** Losing a deal can make a task. Leave the open columns intact until the load is over. */
export async function loseDeals(who: Context, sql: (text: string) => string) {
  const workspace = String(who.workspace["workspace_id"]);
  const lost = await lostOf(who);
  const day = sql("SELECT current_date + 14");
  const open = sql(`SELECT id, stage FROM deals WHERE workspace_id='${workspace}'
    AND closed IS NULL AND trashed_at IS NULL ORDER BY id LIMIT 520`).split("\n");
  if (open.length !== 520) throw new Error("Too few open deals.");
  const batch = (n: number) =>
    open.splice(0, n).map((row) => {
      const [id, saw] = row.split("|");
      return {
        kind: "deal",
        id,
        edit: [
          { field: "stage", saw, want: lost.stage },
          { field: "lost_because", want: lost.lost_because },
          { field: "try_again_on", want: day },
        ],
      };
    });
  const one = await measure("Lose one deal and set a reminder", 50, () => save(who, batch(1)));
  const before = host();
  const from = performance.now();
  await save(who, batch(500));
  const many = report(
    "Lose 500 deals and set reminders",
    [performance.now() - from],
    2000,
    before,
    true,
  );
  return one && many;
}
