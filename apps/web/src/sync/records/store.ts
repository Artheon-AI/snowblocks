import type { News, RecordData, RecordPoint, Records } from "./types";

type Held = {
  /** Missing once a read left it out. */
  record?: RecordData | undefined;
  /** The latest revision at which it was so. */
  at: number;
};

/** So many records can be asked for at once. */
const BATCH = 100;
/** So many requests for records wait at a time. Whoever scrolls on needs the later ones more. */
const LANES = 2;
/** The next attempt after one that did not help, by how many there were. */
export const retryAfter = (failures: number) => Math.min(10_000, 500 * 2 ** (failures - 1));

/**
 * Every record that the page has, once, whichever lists show it. It learns from the server that
 * a record changed, and reads it again when somebody looks at it.
 */
export function createStore({
  read,
  links,
  first,
  changed,
}: {
  read: (ids: string[]) => Promise<Records | undefined>;
  /** The records that this one links to. */
  links: (record: RecordData) => string[];
  /** The page has its first records, and can hear of changes from now on. */
  first: () => void;
  /** Another record is there now, or none, or it was read again and is the same. */
  changed: (id: string) => void;
}) {
  let held = new Map<string, Held>();
  /** The revision with which the server last named a record, or a kind with many changes. */
  let heard = new Map<string, number>();
  let many = new Map<string, number>();
  /** To be read once more, whatever is known. */
  let again = new Set<string>();
  /** Up to where the page heard of every change. */
  let point: RecordPoint | undefined;
  /** Counts the histories. A database that goes back to a copy starts another. */
  let history = 0;

  /** The records that somebody looks at now. */
  const viewers = new Set<() => string[]>();
  let loading = new Set<string>();
  let lanes = 0;
  let failures = 0;
  let isQueued = false;
  let later: ReturnType<typeof setTimeout> | undefined;

  function isOld(id: string) {
    const known = held.get(id);
    if (!known || again.has(id)) return true;
    const news = Math.max(heard.get(id) ?? 0, many.get(known.record?.kind ?? "") ?? 0);
    return known.at < news;
  }

  /**
   * The only place where a record comes in. Answers can arrive in another order than they were
   * made in. Of two versions the higher one counts. Without a record there is no version, so
   * the later revision counts.
   */
  function take({ revision, mark, records, linked }: Records, asked: string[] = []) {
    if (!point) {
      point = { revision, mark };
      first();
    }
    const found = new Map([...linked, ...records].map((record) => [record.id, record]));
    for (const id of new Set([...asked, ...found.keys()])) {
      const [now, before] = [found.get(id), held.get(id)];
      const isOlder =
        before &&
        (now && before.record ? now.version < before.record.version : revision < before.at);
      if (isOlder) continue;
      const isSame = !!before && before.record?.version === now?.version;
      held.set(id, {
        record: isSame ? before.record : now,
        at: Math.max(before?.at ?? 0, revision),
      });
      if (!isSame || asked.includes(id)) changed(id);
    }
  }

  /** Read what somebody looks at and is missing or old. */
  function load() {
    if (isQueued) return;
    isQueued = true;
    queueMicrotask(() => {
      isQueued = false;
      const inSight = [...viewers].flatMap((ids) => ids());
      // Whoever looks at a record sees what those are called that it links to.
      const behind = inSight.flatMap((id) => {
        const record = held.get(id)?.record;
        return record ? links(record) : [];
      });
      const wanted = new Set([...inSight, ...behind]);
      const old = [...wanted].filter((id) => !loading.has(id) && isOld(id));
      for (let from = 0; from < old.length && lanes < LANES; from += BATCH)
        void ask(old.slice(from, from + BATCH));
    });
  }
  async function ask(ids: string[]) {
    const [began, mine, told] = [history, loading, point?.revision ?? 0];
    ids.forEach((id) => (mine.add(id), again.delete(id)));
    lanes++;
    const answer = await read(ids);
    lanes--;
    ids.forEach((id) => mine.delete(id));
    if (began !== history) return load();
    if (answer) take(answer, ids);
    else ids.forEach((id) => again.add(id));
    if (answer && answer.revision >= told) {
      failures = 0;
      return load();
    }
    // Nobody answered, or the server knows less than it said. It may have gone back to a copy.
    clearTimeout(later);
    later = setTimeout(load, retryAfter(++failures));
  }

  return {
    get: (id: string) => held.get(id)?.record,
    /** Whether the server said that there is no such record. */
    isGone: (id: string) => held.has(id) && !held.get(id)!.record,
    /** Whether what is known of it is all that the server told of. */
    isCurrent: (id: string) => !isOld(id) && !loading.has(id),
    take,
    load,
    /** Read it once more, because it was just saved. */
    reread(id: string) {
      again.add(id);
      load();
    },
    /** Keep the records with these IDs up to date, until the returned function is called. */
    show(ids: () => string[]) {
      viewers.add(ids);
      load();
      return () => void viewers.delete(ids);
    },
    history: () => history,
    /** What the page tells the server that it knows. Nothing before the first record. */
    point: () => point,
    /**
     * Take in what changed since `asked`. Only records in sight are read again. The others wait
     * until somebody looks at them.
     */
    hear(asked: RecordPoint, news: News) {
      // The page moved to another history since it asked.
      if (asked !== point) return;
      point = { revision: news.revision, mark: news.mark };
      if (news.known) {
        for (const { id } of news.changed) heard.set(id, news.revision);
        for (const kind of news.many) many.set(kind, news.revision);
        return load();
      }
      // Versions of another history say nothing about those here.
      history++;
      const ids = [...held.keys()];
      [held, heard, many] = [new Map(), new Map(), new Map()];
      [again, loading] = [new Set(), new Set()];
      ids.forEach(changed);
      load();
    },
  };
}
export type Store = ReturnType<typeof createStore>;
