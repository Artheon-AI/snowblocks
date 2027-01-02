import type { Runs } from "./runs";
import type { News, Person, RecordData, RecordPerson, RecordPoint, Records, Relied } from "./types";

type Held = {
  /** Missing once a read left it out. */
  record?: RecordData | undefined;
  /** The latest revision at which it was so. */
  at: number;
  /** An answer was about it, and said what only such an answer says. */
  isItself?: boolean;
};

/** So many records can be asked for at once. */
const BATCH = 100;
/** So many requests for records wait at a time. Whoever scrolls on needs the later ones more. */
const LANES = 2;
/** The server takes so many points at once. */
const POINTS = 50;
/** The next attempt after one that did not help, by how many there were. */
export const retryAfter = (failures: number) => Math.min(10_000, 500 * 2 ** (failures - 1));

/**
 * Every record that the page has, once, whichever lists show it. It learns from the server that
 * a record changed, and reads it again when somebody looks at it.
 */
export function createStore({
  read,
  links,
  workedOut,
  first,
  changed,
  met,
  runs,
}: {
  /** Null if the server refused, and nothing if nobody answered. */
  read: (ids: string[], isShort: boolean) => Promise<Records | null | undefined>;
  /** The records that this one links to. */
  links: (record: RecordData) => string[];
  /** The fields that a kind says only in an answer about the record itself. */
  workedOut: (kind: string) => string[];
  /** The page has its first records, and can hear of changes from now on. */
  first: () => void;
  /** Another record is there now, or none, or a read of it ended that told nothing new. */
  changed: (id: string) => void;
  /** Somebody else is among `named`, or is called something else. */
  met: () => void;
  /** What agents changed on the records. */
  runs: Pick<Runs, "take">;
}) {
  let held = new Map<string, Held>();
  /** What each is worth in the currency of the workspace, as far as it is worth something. */
  let worths = new Map<string, string>();
  /** Everybody whom an answer named, by their account. The last one knows their name best. */
  let people = new Map<string, RecordPerson>();
  /** The same people and whoever the history names, by their username. */
  let named: ReadonlyMap<string, Person> = new Map();
  /** The revision with which the server last named a record, or a kind with many changes. */
  let heard = new Map<string, number>();
  let many = new Map<string, number>();
  /** To be read once more, whatever is known. */
  let again = new Set<string>();
  /** The server did not say what these are. Nobody asks for them before the next attempt. */
  let refused = new Set<string>();
  /** Up to where the page heard of every change. */
  let point: RecordPoint | undefined;
  let jobs: number | undefined;
  /** From here on it heard of them. */
  let start = Infinity;
  /**
   * What answers were from that came since. A copy of the database can be from after `point` and
   * from before one of these, and then something that the page shows was never there.
   */
  let seen: RecordPoint[] = [];
  /** Counts the histories. A database that goes back to a copy starts another. */
  let history = 0;

  /** The records that somebody looks at now, and those of which they need every text. */
  const viewers = new Set<() => string[]>();
  const readers = new Set<() => string[]>();
  /** And those of which they need what the server works out. */
  const askers = new Set<() => string[]>();
  let loading = new Set<string>();
  let lanes = 0;
  let failures = 0;
  let isQueued = false;
  let later: ReturnType<typeof setTimeout> | undefined;

  function isOld(id: string) {
    const known = held.get(id);
    return !known || again.has(id) || known.at < newsOf(id, known.record);
  }
  /** The revision of the last news about it. */
  const newsOf = (id: string, record: RecordData | undefined) =>
    Math.max(heard.get(id) ?? 0, many.get(record?.kind ?? "") ?? 0);

  /** The page has something from this revision, so it has to hear when that is gone. */
  function rely({ revision, mark }: RecordPoint) {
    if (!point) {
      point = { revision, mark };
      start = revision;
      first();
    } else if (![point, ...seen].some((known) => known.mark === mark))
      seen = [...seen, { revision, mark }].slice(-POINTS);
  }

  /**
   * The page shows what was there at this revision. The first answers can arrive in another order
   * than they were made in, and then it has to hear of everything since the oldest one.
   */
  function shows({ revision, mark }: RecordPoint) {
    if (point && revision < start) {
      seen = [...seen, point].slice(-POINTS);
      point = undefined;
    }
    rely({ revision, mark });
  }

  /** An answer named these people. */
  function meet(all: Person[]) {
    const news = all.filter(({ username, name }) => named.get(username)?.name !== name);
    if (!news.length) return;
    named = new Map([...named, ...news.map((person) => [person.username, person] as const)]);
    met();
  }

  /**
   * The only place where a record comes in. Answers can arrive in another order than they were
   * made in. Of two versions the higher one counts. Without a record there is no version, and what
   * a record links to can be erased without another one, so then the later revision counts.
   */
  function take(
    { revision, mark, records, linked, people: somebody, worth = {}, runs: ran = {} }: Records,
    asked: string[] = [],
  ) {
    shows({ revision, mark });
    for (const person of somebody) people.set(person.account_id, person);
    meet(somebody);
    const own = new Set(records.map(({ id }) => id));
    const found = new Map([...linked, ...records].map((record) => [record.id, record]));
    const erased = new Set<string>();
    const old: string[] = [];
    const news: string[] = [];
    const wanted = readInFull();
    for (const id of new Set([...asked, ...found.keys()])) {
      const before = held.get(id);
      const came = own.has(id) ? found.get(id) : withKnown(found.get(id), before?.record);
      const isNewer = (came?.version ?? 0) - (before?.record?.version ?? 0);
      const isOlder =
        before && (came && before.record && isNewer ? isNewer < 0 : revision < before.at);
      // One that went because of some news does not come back with an answer from before that.
      if (isOlder || (!before && revision < newsOf(id, came))) {
        // Something newer came while this was read, and somebody can wait for the read to end.
        if (asked.includes(id)) news.push(id);
        continue;
      }
      // Whoever has the text open keeps what they see until all of the next one is there.
      if (isNewer && came?.partial && before?.record && !before.record.partial && wanted.has(id)) {
        old.push(id);
        continue;
      }
      const now = withText(came, before?.record);
      if (!now && (!before || before.record)) erased.add(id);
      // Only of the records themselves an answer says what they are worth.
      const isWorth = !own.has(id) || worths.get(id) === worth[id];
      if (own.has(id) && worth[id] !== undefined) worths.set(id, worth[id]);
      else if (own.has(id) || !now) worths.delete(id);
      const isRun = (own.has(id) || !now) && runs.take(id, ran[id]);
      const isSame = !!before && JSON.stringify(before.record) === JSON.stringify(now);
      held.set(id, {
        record: isSame ? before.record : now,
        at: Math.max(before?.at ?? 0, revision),
        isItself: own.has(id) || !!before?.isItself,
      });
      if (!isSame || !isWorth || isRun || asked.includes(id)) news.push(id);
      // Another version can be worth something else, and this answer did not say it.
      if (now && isNewer && !own.has(id) && workedOut(now.kind).some((key) => key in now))
        old.push(id);
    }
    // Whoever hears of one can look at another that came with it.
    news.forEach(changed);
    if (old.length) {
      old.forEach((id) => again.add(id));
      load();
    }
    if (!erased.size) return;
    // Whatever led there leads nowhere now, and nobody else says so.
    for (const [id, { record }] of held)
      if (record && links(record).some((to) => erased.has(to))) again.add(id);
    load();
  }

  /**
   * A record that another one leads to comes without what is worked out for it. What is known of
   * that stays, or a table would lose it with the next answer about something else.
   */
  function withKnown(now: RecordData | undefined, before: RecordData | undefined) {
    const known = now && before ? workedOut(now.kind).filter((key) => key in before) : [];
    if (!known.length) return now;
    const all: RecordData = { ...before!, ...now! };
    // In the order of before, so that the same record is seen to be the same.
    const said = Object.entries(all).filter(([key]) => key in now! || known.includes(key));
    return Object.fromEntries(said) as RecordData;
  }

  /**
   * An answer with the first words takes no text away that is there already. What a list said of
   * them last stays beside the text, because a read does not say it.
   */
  function withText(now: RecordData | undefined, before: RecordData | undefined) {
    if (!now || !before) return now;
    if (now.partial) {
      if (before.partial || now.version !== before.version) return now;
      const { excerpt: _, ...whole } = before;
      return now.excerpt === undefined ? whole : { ...whole, excerpt: now.excerpt };
    }
    return before.excerpt === undefined ? now : { ...now, excerpt: before.excerpt };
  }
  const readInFull = () => new Set([...readers].flatMap((ids) => ids()));

  /** What somebody looks at, and what those are called that it links to. */
  function inSight() {
    const ids = [...viewers, ...readers, ...askers].flatMap((ids) => ids());
    const behind = ids.flatMap((id) => {
      const record = held.get(id)?.record;
      return record ? links(record) : [];
    });
    return new Set([...ids, ...behind]);
  }

  /** Read what somebody looks at and is missing or old. */
  function load() {
    if (isQueued) return;
    isQueued = true;
    queueMicrotask(() => {
      isQueued = false;
      const wanted = readInFull();
      const asked = new Set([...askers].flatMap((ids) => ids()));
      const isOnlyLinked = (id: string) => asked.has(id) && !held.get(id)?.isItself;
      const isShort = (id: string) => wanted.has(id) && !!held.get(id)?.record?.partial;
      const old = [...inSight()].filter(
        (id) =>
          !loading.has(id) && !refused.has(id) && (isOld(id) || isShort(id) || isOnlyLinked(id)),
      );
      for (const isWhole of [true, false]) {
        const those = old.filter((id) => wanted.has(id) === isWhole);
        for (let from = 0; from < those.length && lanes < LANES; from += BATCH)
          void ask(those.slice(from, from + BATCH), !isWhole);
      }
    });
  }
  async function ask(ids: string[], isShort: boolean) {
    const [began, mine, told] = [history, loading, point?.revision ?? 0];
    ids.forEach((id) => (mine.add(id), again.delete(id)));
    lanes++;
    const answer = await read(ids, isShort);
    lanes--;
    ids.forEach((id) => mine.delete(id));
    if (began !== history) return load();
    if (answer) take(answer, ids);
    else ids.forEach((id) => (again.add(id), answer === null && refused.add(id)));
    if (answer && answer.revision >= told) {
      failures = 0;
      return load();
    }
    // Nobody answered, or the server knows less than it said. It may have gone back to a copy.
    clearTimeout(later);
    later = setTimeout(() => {
      refused.clear();
      load();
    }, retryAfter(++failures));
  }

  function follow(all: Set<() => string[]>, ids: () => string[]) {
    all.add(ids);
    load();
    return () => void all.delete(ids);
  }

  return {
    get: (id: string) => held.get(id)?.record,
    worth: (id: string) => worths.get(id),
    person: (account: string) => people.get(account),
    meet,
    named: () => named,
    /** Whether what the server works out for it is there, or it has no record. */
    isItself: (id: string) => !!held.get(id)?.isItself || (held.has(id) && !held.get(id)!.record),
    /** Whether the server said that there is no such record. */
    isGone: (id: string) => held.has(id) && !held.get(id)!.record,
    /** Whether what is known of it is all that the server told of. */
    isCurrent: (id: string) => !isOld(id) && !loading.has(id),
    take,
    rely,
    shows,
    load,
    /** Read it once more, because it was just saved. */
    reread(id: string) {
      again.add(id);
      load();
    },
    /** Something else than the record changed what this kind says, so each is read once more. */
    outdate(kind: string) {
      for (const [id, { record }] of held) if (record?.kind === kind) again.add(id);
      load();
    },
    /**
     * Keep the records with these IDs up to date, until the returned function is called. `isWhole`
     * is for whoever needs also the text that a list leaves out.
     */
    show(ids: () => string[], isWhole = false) {
      return follow(isWhole ? readers : viewers, ids);
    },
    /** The same for whoever needs what the server works out for them. */
    showItself: (ids: () => string[]) => follow(askers, ids),
    history: () => history,
    /** What the page tells the server that it knows. Nothing before the first record. */
    point: (): Relied | undefined =>
      point && { ...point, seen, ...(jobs === undefined ? {} : { jobs }) },
    /**
     * Take in what changed since `asked`. Only records in sight are read again. The others go until
     * somebody looks at them, because one of them can have been erased. Gives false if the page
     * moved on since it asked.
     */
    hear(asked: Relied, news: News) {
      if (asked.mark !== point?.mark) return false;
      point = { revision: news.revision, mark: news.mark };
      jobs = news.jobs ?? undefined;
      // Something in between can repeat an older answer, which knows nothing of the later ones.
      const checked = asked.seen.filter(({ revision }) => revision <= news.revision);
      const known = [point, ...checked].map(({ mark }) => mark);
      seen = news.known ? seen.filter(({ mark }) => !known.includes(mark)) : [];
      if (news.known) {
        for (const { id } of news.changed) heard.set(id, news.revision);
        for (const id of news.steps ?? []) heard.set(id, news.revision);
        for (const kind of news.many) many.set(kind, news.revision);
        const seen = inSight();
        const gone = [...held.keys()].filter((id) => !seen.has(id) && isOld(id));
        gone.forEach((id) => held.delete(id));
        gone.forEach(changed);
        load();
        return true;
      }
      // Versions of another history say nothing about those here.
      history++;
      start = news.revision;
      const ids = [...held.keys()];
      [held, heard, many, people] = [new Map(), new Map(), new Map(), new Map()];
      worths = new Map();
      [again, refused, loading, named] = [new Set(), new Set(), new Set(), new Map()];
      met();
      ids.forEach(changed);
      load();
      return true;
    },
  };
}
export type Store = ReturnType<typeof createStore>;
