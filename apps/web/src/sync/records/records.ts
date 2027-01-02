import { daysSince, today, todayIn } from "@/lib/days";
import type { Hands } from "@/lib/hands";
import type { Transfers } from "@/sync/transfers/types";
import { saidBy } from "./said-by";
import { createActs } from "./acts";
import { rowsOfDone, shownAsDone } from "./done-rows";
import type { Move } from "./moves";
import { createBoard, plainBoard, type Board } from "./board";
import { calledBy, columnOf, textsOf } from "./columns";
import { createDraft } from "./draft";
import { createEdits, type At } from "./edits";
import { createFind } from "./find";
import { createHits, type Hits } from "./hits";
import { keep, type LookedAt } from "./looked-at";
import { createKinds } from "./kinds";
import { createLines } from "./lines";
import { createFields } from "./fields";
import { createLinking } from "./linking";
import { createList, plainQuery, type List } from "./list";
import { missingIn, type Missing } from "./missing";
import { createNewDay } from "./new-day";
import { newName } from "./newcomers";
import { createRuns } from "./runs";
import { createStore } from "./store";
import { createTimeline, type Timeline } from "./timeline";
import { createTold } from "./told";
import type { Undos } from "./undos";
import { createUploads } from "./uploads";
import { noHands, noTransfers, noWritings } from "./without";
import { whoChanged } from "./who";
import { createWriting } from "./writing";
import type { KeptWritings } from "./written";
import type {
  About,
  Adding,
  Column,
  Field,
  FieldChange,
  Kind,
  News,
  OwnRun,
  Query,
  RecordData,
  Relied,
  Requests,
  Writes,
} from "./types";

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
    writings = noWritings,
    transfers = noTransfers,
    hands = noHands,
  }: {
    /** The database went back to a copy. */
    restored: () => void;
    /** How many cells, acts and lines have something that is not known to be saved, and how many texts. */
    unsaved: (count: number, texts: number) => void;
    /** Where the undos of runs are kept that are not finished. */
    undos?: Undos;
    /** How long texts are saved, and where those are kept that the server does not have yet. */
    writings?: KeptWritings & Writes;
    /** How the content of files goes to the server and comes back. */
    transfers?: Transfers;
    /** What the person does, so that nothing moves under their hands when a day begins. */
    hands?: Hands;
  },
) {
  const told = createTold();
  const requests: Requests = {
    ...given,
    async history(...asked) {
      const history = await given.history(...asked);
      if (history) store.meet(history.entries.flatMap(({ person }) => person ?? []));
      return history;
    },
  };
  let ask = () => {};
  const lists = new Map<string, List>();
  const hits = new Map<string, Hits>();
  const boards = new Map<string, Board>();
  /** What runs again after a record of its kinds changed. */
  const each = (does: (one: List | Hits | Board) => void) =>
    [lists, hits, boards].forEach((all) => all.forEach(does));
  const { day, days, goOn } = createNewDay({ hands, each, kinds: () => [...fields.keys()] });
  const timelines = new Map<string, Timeline>();
  /** The cells with something that is not known to be saved. */
  let open: At[] = [];
  /** Those of them that wait for the person. */
  let needing: At[] = [];
  /** Records with what this person did to them, until something about them changes. */
  const seen = new Map<string, RecordData | undefined>();
  /** The cells of a record that are open, as the same list while they are the same. */
  const openIn = new Map<string, At[]>();
  const changes = () =>
    open.length + acts.unfinished() + lines.unsaved() + uploads.unsaved() + linking.unsaved();
  const count = () => unsaved(changes(), writing.unsaved());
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
    links: (record) => (linksOf.get(record.kind) ?? []).flatMap((field) => textsOf(record, field)),
    workedOut: (kind) => kindOf(kind)?.workedOut ?? [],
    first: () => ask(),
    met: () => told.tell("named"),
    changed(id) {
      if (store.isGone(id)) edits.erased(id);
      edits.read(id);
      writing.read(id);
      changed(id);
    },
  });
  const { fields, options, learn, ...learning } = createFields({
    ask: requests.fields,
    isWatched: () => told.isWatched("fields"),
    told() {
      linking.go();
      each((one) => one.fieldsChanged());
      told.tell("fields");
    },
  });
  const { of: kindOf, isSaidElsewhere, onTimelineOf, answers } = createKinds(kinds, fields);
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
  const writing = createWriting({
    ...{ store, kept: writings, counted: () => count() },
    rules: (kind) => kindOf(kind)?.writes ?? {},
    async write(operation, kind, id, what, isLast) {
      const answer = await writings.write(operation, kind, id, what, isLast);
      if ("add" in what && answer && "version" in answer) admit([{ kind, id }]);
      return answer;
    },
    began: (operation, of) => acts.wrote(operation, of),
    ended: (operation, mark, joined) => acts.ended(operation, mark, undefined, joined),
    spokeSince: (record, adds) => linking.add(record, adds),
  });
  const draft = createDraft(writings);
  const linking = createLinking({
    ...{ knows: (kind) => fields.has(kind), learn: (kind) => void learn(kind) },
    ...{ set: edits.set, counted: () => count() },
  });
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
      // Their last words are saved before it goes to the trash, and are there again when it is back.
      settled: (id) => Promise.all([edits.settled(id), writing.settled(id)]).then(() => undefined),
      hold: (by, move, ids) =>
        edits.hold(
          by,
          ids.flatMap((id) => broughtBy(move, id) ?? []),
        ),
      opens: ({ kind, column, to }, was = "") =>
        !!optionIn(kind, column, was)?.means && !optionIn(kind, column, to)?.means,
      ends: ({ kind, column, to }) => !!optionIn(kind, column, to)?.means,
      holdDone(by, record, isDone) {
        edits.hold(by, shownAsDone(kindOf(record.kind), edits.seen(record.id), isDone));
      },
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
      uploads.arrived(ids);
      lists.forEach((list) =>
        isThere === !!list.query.trash ? list.takeOut(ids) : list.putBack(ids),
      );
      // One that comes back stands where the next answer says.
      if (!isThere) boards.forEach((board) => board.takeOut(ids));
    },
    rows: rowsOfDone(lists, kindOf),
    changed() {
      told.tell("acts", true);
      count();
    },
  });

  /**
   * Add new records, of which the last one is what somebody is after. Whoever got no answer asks
   * again with the same operation. `isSeen` finds out whether they see it by itself, and `says`
   * is what the page tells them, if that is more than that it is added.
   */
  async function add(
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
      admit([{ kind, id }, ...others]);
    }
    return answer;
  }
  /** This person added these. The lists of other records learn of it by the news. */
  function admit(those: Pick<Adding, "kind" | "id">[]) {
    // Rows that say something of it stay for whoever added it, as after every other change.
    if (isSaidElsewhere(those)) told.tell("made");
    lists.forEach((list) => list.added(those));
    boards.forEach((board) => board.refresh());
    ask();
  }
  /**
   * Add or change a field of the team. Once this answers, every place on the page has it. Whoever
   * got no answer asks again with the same operation.
   */
  async function changeField(operation: string, change: FieldChange) {
    const began = store.history();
    const answer = await requests.field(operation, change);
    if (began !== store.history()) return undefined;
    if (answer && "field" in answer) {
      const { field, revision, mark } = answer;
      const { kind } = change;
      if (revision && mark) {
        store.rely({ revision, mark });
        const isNew = "add" in change;
        const name = isNew
          ? change.add.name
          : (change.edit.name ?? fields.get(kind)?.find((one) => one.field === field)?.name ?? "");
        acts.changedField(mark, {
          ...{ did: "field", kind, name },
          what: isNew ? "added" : "edited",
        });
      }
      await learning.learnAnew(kind);
      ask();
      return { field };
    }
    // What is there is something else than they saw.
    if (answer) ask();
    return answer;
  }
  const uploads = createUploads({
    transfers,
    // The list that they are in shows them, so no message has to.
    add: (operation, file) => add(operation, [file], { isSeen: () => Promise.resolve(true) }),
    ...{ remove: (file) => acts.delete(file), counted: () => count() },
  });

  const finding = createFind({ store, requests });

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
  const basis = { requests, store, day };
  /** Every question that lists records, and here alone it learns what of it is not there. */
  function question<T extends LookedAt>(
    known: Map<string, T>,
    create: (query: Query, needs: typeof basis & { missing: () => Missing[] }) => T,
    query: Query,
  ): T {
    const missing = () => missingIn(query, fields.get(query.kind));
    return keep(known, JSON.stringify(query), () => create(query, { ...basis, missing }));
  }
  const listOf = (query: Query) => question(lists, createList, plainQuery(query));
  const boardOf = (query: Query) => question(boards, createBoard, plainBoard(query));
  return {
    /** Ask at once what changed. */
    wake: () => ask(),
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
    hits: (query: Query): Hits => question(hits, createHits, plainQuery(query)),
    /** What happened, by what it is about. */
    timeline(about: About): Timeline {
      const needs = { requests, store, kinds: onTimelineOf(about) };
      return keep(timelines, JSON.stringify(about), () => createTimeline(about, needs));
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
      const { unnamed } = kindOf(record.kind) ?? {};
      if (unnamed && !(record as { title?: string | null }).title?.trim()) return unnamed;
      return calledBy(record) || "No name";
    },
    whoChanged: whoChanged(requests),
    person: store.person,
    /** What a record is worth in the currency of the workspace. */
    worth: store.worth,
    /** Everybody whom an answer named, by their username. The same until somebody else is. */
    named: store.named,
    watchNamed: (changed: () => void) => told.watch("named", changed),
    ...finding,
    ...{ similar: requests.similar, mentions: requests.mentions, stays: requests.stays },
    add,
    /** What the records of a kind can say. */
    fields: (kind: string) => fields.get(kind),
    hasNoFields: (kind: string) => learning.hasFailed(kind),
    learn,
    column,
    /** What the option of a choice is called, also one that the team removed meanwhile. */
    optionName: ({ kind, column }: Pick<At, "kind" | "column">, id = "") =>
      optionIn(kind, column, id)?.name ?? "another stage",
    ...answers,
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
      uploads.askAgain();
    },
    needing: () => needing,
    /** What somebody typed under a table to add it. */
    lines,
    /** The records with long texts in which people write together. */
    ...{ writing, draft },
    /** The files that they put on records, until those are there. */
    uploads,
    /** How the content of a file comes to this page or this machine. */
    transfers,

    /** What this person did to whole records or took back, the last one last. */
    acts: acts.all,
    watchActs: (changed: () => void) => told.watch("acts", changed),
    ...{ complete: acts.complete, completeAll: acts.completeAll },
    ...{ delete: acts.delete, deleteAll: acts.deleteAll },
    ...{ move: acts.move, moveAgain: acts.moveAgain },
    ...{
      editAll: acts.editAll,
      changeOption: acts.changeOption,
      changedSetting: acts.changedSetting,
      restore: acts.restore,
      changeField,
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
    days,
    /** Another rate or another currency counts, so amounts are worth and can be something else. */
    otherRates() {
      const all = [...fields].filter(([, of]) => of.some((one) => one.type === "money"));
      const kinds = all.map(([kind]) => kind);
      for (const kind of kinds) {
        void learn(kind);
        store.outdate(kind);
      }
      if (kinds.length) each((one) => one.hear(kinds));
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
          for (const { name, follows = [], affected } of kinds)
            if (follows.some((kind) => heard.includes(kind) && !affected?.(kind, news)))
              store.outdate(name);
          // A change that reached none of this kind cannot reorder its lists either.
          if (heard.length)
            each((one) => {
              const affected = kindOf(one.kind)?.affected;
              const changed = heard.filter((kind) => affected?.(kind, news)?.length !== 0);
              if (changed.length) one.hear(changed);
            });
          // Whoever is done with a run changed nothing that a history has.
          if (isOther) timelines.forEach((timeline) => timeline.hear(news));
        } else {
          options.clear();
          edits.restored();
          writing.restored();
          acts.restored();
          for (const kind of fields.keys()) void learn(kind);
          each((one) => one.restart());
          timelines.forEach((timeline) => timeline.restart());
          restored();
        }
      }
      // Who has read no record yet has no point to hear news from, but may look at the options.
      if (!asked) learning.allAgain();
      each((one) => one.reached());
      timelines.forEach((timeline) => timeline.reached());
      learning.reached();
      keeping.forEach((run) => void keepRun(run));
      store.load();
      edits.askAgain();
      acts.askAgain();
      writing.askAgain();
      uploads.askAgain();
      goOn();
    },
  };
}
export type RecordsOfPage = ReturnType<typeof createRecords>;
export type { At };
