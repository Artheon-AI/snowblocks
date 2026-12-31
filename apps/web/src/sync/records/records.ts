import { addDays, daysSince, today, todayIn, type Days } from "@/lib/days";
import { saidBy } from "./said-by";
import { createActs } from "./acts";
import type { Move } from "./moves";
import { createBoard, plainBoard, type Board } from "./board";
import { calledBy, cellsOf, columnOf, textsOf } from "./columns";
import { createEdits, type At } from "./edits";
import { createHits, type Hits } from "./hits";
import { createLines } from "./lines";
import { createFields } from "./fields";
import { createList, plainQuery, type List } from "./list";
import { newName } from "./newcomers";
import { createRuns } from "./runs";
import { createStore } from "./store";
import { createTimeline, type Timeline } from "./timeline";
import { createTold } from "./told";
import type { Undos } from "./undos";
import type {
  About,
  Adding,
  Column,
  Field,
  Kind,
  News,
  OwnRun,
  Query,
  RecordData,
  Relied,
  Requests,
  Words,
} from "./types";

/** So long a list or a timeline stays after the last one who looked at it. */
const KEPT = 60_000;
const noWords: Record<string, Words> = {};
/** The server reads no longer search. */
const LONGEST = 200;

/**
 * The records of one membership, as far as this page has them, with what its person did to them.
 * It names no kind. It lives as long as the `Work` it belongs to.
 */
export function createRecords(
  kinds: Kind[],
  given: Requests,
  {
    restored,
    unsaved,
    undos = new Map<string, string>(),
  }: {
    /** The database went back to a copy. */
    restored: () => void;
    /** How many cells, acts and lines have something that is not known to be saved. */
    unsaved: (count: number) => void;
    /** Where the undos of runs are kept that are not finished. */
    undos?: Undos;
  },
) {
  const told = createTold();
  const requests: Requests = {
    ...given,
    async history(about, cursor) {
      const history = await given.history(about, cursor);
      if (history) store.meet(history.entries.flatMap(({ person }) => person ?? []));
      return history;
    },
  };
  let ask = () => {};
  /** Say that nobody looks at it any more. It goes after a while, for whoever comes back to it. */
  function letGo<T extends { isShown: () => boolean }>(all: Map<string, T>, key: string, one: T) {
    clearTimeout(leaving.get(one));
    const go = () => !one.isShown() && all.get(key) === one && all.delete(key);
    leaving.set(one, setTimeout(go, KEPT));
  }
  const leaving = new WeakMap<object, ReturnType<typeof setTimeout>>();
  /** The one with this key, which is let go a while after nobody looks at it any more. */
  function keep<T extends { isShown: () => boolean; show: () => () => void }>(
    all: Map<string, T>,
    key: string,
    make: () => T,
  ): T {
    const known = all.get(key);
    if (known) return known;
    const made = make();
    const one: T = {
      ...made,
      show() {
        // It can have been let go while its page was only hidden.
        if (!all.has(key)) all.set(key, one);
        const hide = made.show();
        return () => {
          hide();
          letGo(all, key, one);
        };
      },
    };
    all.set(key, one);
    // Also one that nobody ever looks at.
    letGo(all, key, one);
    return one;
  }
  const lists = new Map<string, List>();
  const hits = new Map<string, Hits>();
  const boards = new Map<string, Board>();
  /** What runs again after a record of its kinds changed. */
  const followed = [lists, hits, boards];
  const timelines = new Map<string, Timeline>();
  /** The cells with something that is not known to be saved. */
  let open: At[] = [];
  /** Those of them that wait for the person. */
  let needing: At[] = [];
  /** Records with what this person did to them, until something about them changes. */
  const seen = new Map<string, RecordData | undefined>();
  /** The cells of a record that are open, as the same list while they are the same. */
  const openIn = new Map<string, At[]>();
  const count = () => unsaved(open.length + acts.unfinished() + lines.unsaved());
  const lines = createLines(() => count());
  function changed(id: string) {
    const [now, next] = [edits.unsaved(), edits.needing()];
    const isMore = now.length !== open.length;
    open = now;
    if (isMore) count();
    if (store.isGone(id)) {
      acts.forget(id);
      timelines.forEach((timeline) => timeline.forget(id));
      lists.forEach((list) => list.query.trash && list.takeOut([id]));
    }
    // Somebody looks at it and has seen nothing of it yet.
    const isMissing = seen.has(id) && !seen.get(id);
    seen.delete(id);
    told.tell(id, isMissing);
    if (JSON.stringify(next) === JSON.stringify(needing)) return;
    needing = next;
    told.tell("needing");
  }
  const linksOf = new Map(kinds.map(({ name, links = [] }) => [name, links]));
  /** Runs that this person is done with, as long as the server did not say that it knows. */
  const keeping = new Set<string>();
  async function keepRun(run: string) {
    keeping.add(run);
    const answer = await requests.keepRun(run);
    if (answer) keeping.delete(run);
    if (answer === "refused") runs.keep(run, false);
  }
  const runs = createRuns(told.tell, () => told.tell("runs"));
  const store = createStore({
    runs,
    read: requests.read,
    links: (record) =>
      (linksOf.get(record.kind) ?? []).flatMap((field) => {
        return textsOf(record, field);
      }),
    workedOut: (kind) => kindOf(kind)?.workedOut ?? [],
    first: () => ask(),
    met: () => told.tell("named"),
    changed(id) {
      if (store.isGone(id)) edits.erased(id);
      edits.read(id);
      changed(id);
    },
  });
  const { fields, options, learn, ...learning } = createFields({
    ask: requests.fields,
    told: () => told.tell("fields"),
  });
  const columns = new Map<string, { of: Field[] | undefined; column: Column | undefined }>();
  /** What a cell is about. Nothing as long as nobody knows the fields of its kind. */
  function column({ kind, column: name }: Pick<At, "kind" | "column">) {
    const [key, of] = [`${kind} ${name}`, fields.get(kind)];
    const known = columns.get(key);
    if (known && known.of === of) return known.column;
    const made = columnOf(
      kinds.find((one) => one.name === kind)!,
      of ?? [],
      name,
      (id) => store.get(id)?.kind,
    );
    columns.set(key, { of, column: made });
    return made;
  }
  const edits = createEdits({
    ...{ store, requests, changed },
    made(id, at) {
      acts.edited(id, at);
      told.tell("made");
    },
    ended: (id, change, follows) => acts.ended(id, change, follows),
    fields: (kind) => fields.get(kind) ?? [],
    columnOf: (at) => column(at)!,
  });
  store.show(edits.needed, true);
  /** What a move changes in a record, as far as the page can say. */
  function broughtBy(move: Omit<Move, "ids">, id: string) {
    const record = edits.seen(id);
    const { kind, column, to, today: day = today() } = move;
    return (
      record &&
      saidBy(move, record, () => {
        const about = { was: optionOf(record, column), is: optionIn(kind, column, to), today: day };
        return kindOf(kind)?.board?.brings(record, about);
      })
    );
  }
  const acts = createActs({
    ...{ store, requests, undos, options, wake: () => ask() },
    edits: {
      ...edits,
      hold: (by, move, ids) =>
        edits.hold(
          by,
          ids.flatMap((id) => broughtBy(move, id) ?? []),
        ),
      opens: ({ kind, column, to }, was = "") =>
        !!optionIn(kind, column, was)?.means && !optionIn(kind, column, to)?.means,
      ends: ({ kind, column, to }) => !!optionIn(kind, column, to)?.means,
    },
    boards: {
      show: (move) => boards.forEach((board) => board.showMoved(move)),
      showBack: (act, move) => boards.forEach((board) => board.showBack(act, move)),
      keep: (act, kept) => boards.forEach((board) => board.keep(act, kept)),
      answered: (act) => boards.forEach((board) => board.answered(act)),
      refresh: () => boards.forEach((board) => board.refresh()),
      async hidden({ kind, to }, ids) {
        const all = [...boards.values()].filter((one) => one.query.kind === kind && one.isShown());
        return all[0]?.hidden(to, ids);
      },
    },
    isOfBoard: ({ kind, column }) => kindOf(kind)?.board?.column === column,
    columnOf: (at) => column(at)!,
    made: () => told.tell("made"),
    moved(ids, isThere) {
      lists.forEach((list) =>
        isThere === !!list.query.trash ? list.takeOut(ids) : list.putBack(ids),
      );
      // One that comes back stands where the next answer says.
      if (!isThere) boards.forEach((board) => board.takeOut(ids));
    },
    changed() {
      told.tell("acts", true);
      count();
    },
  });

  /** The records of a kind that a search for this text finds, for a choice of one. */
  async function find(kind: string, text: string) {
    const began = store.history();
    const list = await requests.list(plainQuery({ kind, search: text.slice(0, LONGEST) }));
    // What was so before the database went back to a copy says nothing of it now.
    if (!list || began !== store.history()) return undefined;
    store.take(list);
    const found = list.records;
    const isAll = list.count <= found.length;
    // Whoever is called exactly like this can be further down.
    const similar =
      isAll || !text ? { similar: [] } : await requests.similar(kind, text.slice(0, LONGEST));
    if (!similar) return undefined;
    // Nobody chooses one in the trash.
    const called = similar.similar.flatMap(({ records }) =>
      records.filter(({ trashed_at }) => !trashed_at).map(({ id }) => id),
    );
    const missing = called.filter((id) => !found.some((record) => record.id === id));
    const others = missing.length ? await requests.read(missing) : undefined;
    if ((missing.length && !others) || began !== store.history()) return undefined;
    if (others) store.take(others);
    const records = [...found, ...(others?.records ?? [])];
    return { found: records.map((one) => ({ id: one.id, name: calledBy(one) })), isAll };
  }

  /** Ask at once what changed. */
  const wake = () => ask();
  const kindOf = (kind: string) => kinds.find(({ name }) => name === kind);
  /** The option that a record has in this field. */
  const optionOf = (record: RecordData, field: string) =>
    optionIn(record.kind, field, (record as Record<string, unknown>)[field]);
  function optionIn(kind: string, field: string, chosen: unknown) {
    const is = fields.get(kind)?.find((one) => one.field === field);
    return is?.type === "choice" ? is.options.find((one) => one.id === chosen) : undefined;
  }
  function seenOf(id: string) {
    if (!seen.has(id)) seen.set(id, edits.seen(id));
    return seen.get(id);
  }
  function listOf(query: Query): List {
    const plain = plainQuery(query);
    return keep(lists, JSON.stringify(plain), () => createList(plain, { requests, store }));
  }
  function boardOf(query: Query): Board {
    const plain = plainBoard(query);
    return keep(boards, JSON.stringify(plain), () => createBoard(plain, { requests, store }));
  }
  return {
    wake,
    /** Whoever follows changes says how to ask at once. */
    follow(atOnce: () => void) {
      ask = atOnce;
    },
    /** The list that asks for this. It is let go a while after nobody looks at it any more. */
    list: listOf,
    /** The board that asks for this. */
    board: boardOf,
    /** What somebody goes through from one record to the next: a list, or the cards of a board. */
    orderOf: (query: Query) => (query.board ? boardOf(query).order : listOf(query)),
    /** The cells of a table in which its search stands. */
    hits(query: Query): Hits {
      const plain = plainQuery(query);
      return keep(hits, JSON.stringify(plain), () => createHits(plain, { requests, store }));
    },
    /** What happened, by what it is about. */
    timeline(about: About): Timeline {
      const joined = kinds.find(({ name }) => name === about.kind)?.joins;
      return keep(timelines, JSON.stringify(about), () =>
        createTimeline(about, {
          ...{ requests, store, kinds: (!about.fields && joined) || [] },
        }),
      );
    },
    /** Keep these records up to date while somebody looks at them. */
    show(ids: string[]) {
      const there = ids.filter((id) => newName(id) === undefined);
      return store.show(() => there);
    },
    /** The same for whoever needs the long texts too, which a list leaves out. */
    showWhole: (ids: string[]) => store.show(() => ids, true),
    /** Whether this cell shows a text that is not there yet. It is not empty then. */
    lacks: edits.lacks,
    get: store.get,
    /** Whether the server said that no record of this kind has this ID. */
    isGone(kind: string, id: string) {
      const record = store.get(id);
      return record ? record.kind !== kind : store.isGone(id);
    },
    /** Whether the server said that there is no record with this ID, such as one that was erased. */
    isMissing: store.isGone,
    /** What people call a record. Some have only an address. Nothing until it is read. */
    called(id: string) {
      const record = store.get(id);
      if (!record) return newName(id) ?? edits.calledNew(id);
      return calledBy(record) || "No name";
    },
    person: store.person,
    /** What a record is worth in the currency of the workspace. */
    worth: store.worth,
    /** Everybody whom an answer named, by their username. The same until somebody else is. */
    named: store.named,
    watchNamed: (changed: () => void) => told.watch("named", changed),
    find,
    ...{ similar: requests.similar, mentions: requests.mentions, stays: requests.stays },
    /**
     * Add new records, of which the last one is what somebody is after. Whoever got no answer asks
     * again with the same operation. `isSeen` finds out whether they see it by itself, and `says`
     * is what the page tells them, if that is more than that it is added.
     */
    async add(
      operation: string,
      records: Adding[],
      { isSeen, says }: { isSeen?: () => Promise<boolean>; says?: string | undefined } = {},
    ) {
      const began = store.history();
      const answer = await requests.add(operation, records);
      // It was added before the database went back to a copy, and may not be in that.
      if (began !== store.history()) return undefined;
      if (answer && "also" in answer) {
        store.rely(answer);
        const { kind, id, add } = records.at(-1)!;
        const stands = add[kindOf(kind)?.board?.column ?? ""];
        const others = [...records.slice(0, -1), ...answer.also].filter((one) => one.id !== id);
        acts.added({ kind, id }, answer, {
          ...{ brought: others[0], isSeen, says },
          stands: typeof stands === "string" ? stands : undefined,
        });
        const ids = [id, ...others.map((one) => one.id)];
        lists.forEach((list) => list.admit(ids));
        boards.forEach((board) => board.refresh());
        // The lists learn of it by the news.
        wake();
      }
      return answer;
    },
    /** What the records of a kind can say. */
    fields: (kind: string) => fields.get(kind),
    hasNoFields: (kind: string) => learning.hasFailed(kind),
    learn,
    column,
    /** What the option of a choice is called, also one that the team removed meanwhile. */
    optionName: ({ kind, column }: Pick<At, "kind" | "column">, id = "") =>
      optionIn(kind, column, id)?.name ?? "another stage",
    /** The cell that says more about one of this kind where people choose one by its name. */
    besideName: (kind: string) => kinds.find(({ name }) => name === kind)?.beside,
    /** The cells that a table of this kind can have a column of. */
    cellsOf: (kind: string) =>
      cellsOf(
        kinds.find(({ name }) => name === kind)!,
        fields.get(kind) ?? [],
      ),
    /** Of which record a cell shows something, if it is not its own. */
    borrows: ({ kind, column }: Pick<At, "kind" | "column">) =>
      kinds.find(({ name }) => name === kind)?.borrows?.[column],
    /** Why nobody can change this cell while its record is as it is, or nothing if they can. */
    barred({ kind, id, column }: At) {
      const only = kindOf(kind)?.only?.[column];
      const record = only && seenOf(id);
      if (!record) return undefined;
      return only.means.includes(optionOf(record, only.field)?.means ?? null)
        ? undefined
        : only.why;
    },
    /** The cell in which somebody changes what this one shows: all values, where they are chosen together. */
    changedIn: (at: At): At => ({ ...at, column: column(at)!.all ?? at.column }),
    /** How a sentence says what a change did to the fields of a kind, see `Words`. */
    words: (kind: string) => kindOf(kind)?.words ?? noWords,
    /** The column whose amounts a table of this kind adds up. */
    sumOf: (kind: string) => kindOf(kind)?.sum,
    /** Whether a cell depends on how its record is. */
    depends: ({ kind, column }: Pick<At, "kind" | "column">) => !!kindOf(kind)?.only?.[column],
    /** The first and the last day that a cell can say, from the day that it is. */
    daysOf({ kind, column }: Pick<At, "kind" | "column">, today: string): Days {
      const { field = "", operators = [] } =
        fields.get(kind)?.find((one) => one.field === column) ?? {};
      if (kindOf(kind)?.ahead?.includes(field)) return { first: addDays(today, 1) };
      // A list can be asked for the days that come, unless none of them ever does.
      return operators.length && !operators.includes("in_next") ? { last: today } : {};
    },
    /** What to say to whoever emptied this cell, if another one says nothing either. */
    together: ({ kind, column }: Pick<At, "kind" | "column">) => {
      const { fields: of, says } = kindOf(kind)?.together ?? {};
      return of?.includes(column.replace(/\W.*$/s, "")) ? says : undefined;
    },
    /** A record with what this person did to it. The same object while it says the same. */
    seen: seenOf,
    /** What a cell says beside its value. `zone` is the one of the workspace. */
    aside({ kind, id, column: name }: At, zone: string) {
      const aside = kinds.find((one) => one.name === kind)?.aside;
      const record = aside && seenOf(id);
      if (!record) return undefined;
      const of = fields.get(kind) ?? [];
      const money = of.find((one) => one.type === "money");
      return aside(name, record, {
        today: todayIn(zone),
        daysSince: (moment) => daysSince(moment, zone),
        option: (field) => optionOf(record, field),
        worth: store.worth(id),
        currency: money?.type === "money" ? money.currencies[0] : undefined,
      });
    },
    /** The cells of a record with something that is not known to be saved. */
    open(id: string) {
      const [now, last] = [open.filter((at) => at.id === id), openIn.get(id)];
      if (last && JSON.stringify(last) === JSON.stringify(now)) return last;
      openIn.set(id, now);
      return now;
    },
    watch: told.watch,
    /** While somebody drags a card, nobody hears that a record changed. */
    hush: told.hush,
    /** Hear of everything that this person changes. */
    watchMade: (made: () => void) => told.watch("made", made),
    watchNeeding: (changed: () => void) => told.watch("needing", changed),
    cell: edits.cell,
    type: edits.type,
    leave: edits.leave,
    finish: edits.finish,
    settled: edits.settled,
    set: edits.set,
    cancel: edits.cancel,
    keepMine: edits.keepMine,
    useSaved: edits.useSaved,
    askAgain: () => {
      edits.askAgain();
      acts.askAgain();
    },
    needing: () => needing,
    /** What somebody typed under a table to add it. */
    lines,

    /** What this person did to whole records or took back, the last one last. */
    acts: acts.all,
    watchActs: (changed: () => void) => told.watch("acts", changed),
    ...{
      delete: acts.delete,
      deleteAll: acts.deleteAll,
      editAll: acts.editAll,
      move: acts.move,
      moveAgain: acts.moveAgain,
      changeOption: acts.changeOption,
      changedSetting: acts.changedSetting,
      restore: acts.restore,
    },
    ...{ erase: acts.erase, undo: acts.undo },
    /** The undo of a run that somebody can go on with. */
    undoing: (run: string) => undos.get(run),
    ...{ lastStep: acts.lastStep, undoLast: acts.undoLast, stop: acts.stop, goOn: acts.goOn },
    nameOf: edits.nameOf,

    /** What an agent changed on a record, as long as somebody has a line about it. */
    run: runs.line,
    /** What an agent made of one of the fields that a cell shows, as long as that stands. */
    marked(at: At) {
      const { of, main, fields } = column(at)!;
      return runs.marked(at.id, of ? [of, ...(main ? [main] : [])] : fields);
    },
    marks: runs.marks,
    /** What the newest agent of this person changed, until they are done with it. */
    ownRun: () => runs.own(),
    watchRun: (changed: () => void) => told.watch("runs", changed),
    /** What is left of a run, with each value before and after. */
    async readRun(run: string, cursor?: string) {
      const began = store.history();
      const answer = await requests.run(run, cursor);
      if (!answer || began !== store.history()) return undefined;
      const { revision, mark, linked, people } = answer;
      store.take({ revision, mark, records: [], linked, people });
      return answer;
    },
    /** Be done with what an agent changed. The lines about it go at once, and elsewhere soon. */
    keepRun(run: string) {
      runs.keep(run);
      void keepRun(run);
    },
    /** Whether nobody has a line about it any more, wherever something of it is left. */
    isRunOver: runs.isOver,
    /** Take back everything that an agent did in one go. */
    undoRun({ run, agent, did }: Pick<OwnRun, "run" | "agent" | "did">) {
      const changes = did.reduce(
        (all, { values, added, deleted, restored }) => all + values + added + deleted + restored,
        0,
      );
      return acts.undo(run, { did: "run", changes, agent });
    },
    /** Of that only what is on one record, or in one field of it. */
    undoPart: acts.undoPart,

    /** What the page says that it knows when it asks for news. */
    point: () => {
      const point = store.point();
      return point && { ...point, runs: runs.mark() };
    },
    /** Another day began, or the days begin at another hour now, so what goes by days can have others. */
    otherDays: () => followed.forEach((all) => all.forEach((one) => one.hear([...fields.keys()]))),
    /** Another rate or another currency counts, so amounts are worth and can be something else. */
    otherRates() {
      const all = [...fields].filter(([, of]) => of.some((one) => one.type === "money"));
      const kinds = all.map(([kind]) => kind);
      for (const kind of kinds) {
        void learn(kind);
        store.outdate(kind);
      }
      if (kinds.length) followed.forEach((all) => all.forEach((one) => one.hear(kinds)));
    },
    /** The server answered this membership, with what changed since `asked` if that was said. */
    hear(asked: Relied | undefined, news: News | undefined) {
      const isOther = !!asked && !!news && news.revision !== asked.revision;
      if (asked && news && store.hear(asked, news)) {
        if (!news.known) runs.restored();
        if (news.runs) runs.hear(news.runs, news.revision);
        const heard = [...news.changed.map((r) => r.kind), ...news.many];
        if (news.known) {
          if (news.arranged) boards.forEach((board) => board.arranged(news.arranged!));
          // A list can be sorted or filtered by an option, and what is expected depends on its chance.
          if (news.options) {
            learning.allAgain();
            heard.push(...fields.keys());
            // Its columns are options, which change seldom, so nobody waits for the next pause.
            boards.forEach((board) => board.refresh());
          }
          // What they say is worked out from others, so they have no change of their own.
          for (const { name, follows = [] } of kinds)
            if (follows.some((kind) => heard.includes(kind))) store.outdate(name);
          // An undo that put nothing back changed no record, and so no list.
          if (heard.length) followed.forEach((all) => all.forEach((one) => one.hear(heard)));
          // Whoever is done with a run changed nothing that a history has.
          if (isOther) timelines.forEach((timeline) => timeline.hear(news));
        } else {
          options.clear();
          edits.restored();
          acts.restored();
          for (const kind of fields.keys()) void learn(kind);
          followed.forEach((all) => all.forEach((one) => one.restart()));
          timelines.forEach((timeline) => timeline.restart());
          restored();
        }
      }
      // Who has read no record yet has no point to hear news from, but may look at the options.
      if (!asked) learning.allAgain();
      followed.forEach((all) => all.forEach((one) => one.retry()));
      timelines.forEach((timeline) => timeline.retry());
      learning.retry();
      keeping.forEach((run) => void keepRun(run));
      store.load();
      edits.askAgain();
      acts.askAgain();
    },
  };
}
export type RecordsOfPage = ReturnType<typeof createRecords>;
export type { At };
