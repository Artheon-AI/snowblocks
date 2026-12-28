import { createEdits, type At } from "./edits";
import { createList, type List } from "./list";
import { createStore } from "./store";
import { createTold } from "./told";
import type { Kind, News, Query, RecordPoint, Requests } from "./types";

/**
 * The records of one membership, as far as this page has them, with what its person did to them.
 * It names no kind. It lives as long as the `Work` it belongs to.
 */
export function createRecords(
  kinds: Kind[],
  requests: Requests,
  {
    restored,
    unsaved,
  }: {
    /** The database went back to a copy. */
    restored: () => void;
    /** How many cells have something that is not known to be saved. */
    unsaved: (count: number) => void;
  },
) {
  const told = createTold();
  let ask = () => {};
  const lists = new Map<string, List>();
  /** The cells with something that is not known to be saved. */
  let open: At[] = [];
  /** Those of them that wait for the person. */
  let needing: At[] = [];
  function changed(id: string) {
    told.tell(id);
    const [now, next] = [edits.unsaved(), edits.needing()];
    if (now.length !== open.length) unsaved(now.length);
    open = now;
    if (JSON.stringify(next) === JSON.stringify(needing)) return;
    needing = next;
    told.tell("needing");
  }
  const linksOf = new Map(kinds.map(({ name, links = [] }) => [name, links]));
  const store = createStore({
    read: requests.read,
    links: (record) =>
      (linksOf.get(record.kind) ?? []).flatMap((field) => {
        const all = (record as Record<string, unknown>)[field] as { id: string }[] | undefined;
        return all?.map(({ id }) => id) ?? [];
      }),
    first: () => ask(),
    changed(id) {
      edits.read(id);
      changed(id);
    },
  });
  const edits = createEdits({ store, kinds, requests, changed });
  store.show(edits.needed);

  /** Ask at once what changed. */
  const wake = () => ask();
  return {
    wake,
    /** Whoever follows changes says how to ask at once. */
    follow(atOnce: () => void) {
      ask = atOnce;
    },
    /** The list that asks for this. */
    list(query: Query) {
      const key = JSON.stringify(query);
      const list = lists.get(key) ?? createList(query, { requests, store });
      lists.set(key, list);
      return list;
    },
    /** Keep these records up to date while somebody looks at them. */
    show: (ids: string[]) => store.show(() => ids),
    get: store.get,
    watch: told.watch,
    watchNeeding: (changed: () => void) => told.watch("needing", changed),
    cell: edits.cell,
    type: edits.type,
    leave: edits.leave,
    cancel: edits.cancel,
    keepMine: edits.keepMine,
    useSaved: edits.useSaved,
    askAgain: edits.askAgain,
    needing: () => needing,
    nameOf: edits.nameOf,

    /** What the page says that it knows when it asks for news. */
    point: store.point,
    /** The server answered this membership, with what changed since `asked` if that was said. */
    hear(asked: RecordPoint | undefined, news: News | undefined) {
      if (asked && news && asked === store.point()) {
        store.hear(asked, news);
        const kinds = [...news.changed.map((r) => r.kind), ...news.many];
        if (news.known) lists.forEach((list) => list.hear(kinds));
        else {
          edits.restored();
          lists.forEach((list) => list.restart());
          restored();
        }
      }
      lists.forEach((list) => list.retry());
      store.load();
      edits.askAgain();
    },
  };
}
export type RecordsOfPage = ReturnType<typeof createRecords>;
export type { At };
