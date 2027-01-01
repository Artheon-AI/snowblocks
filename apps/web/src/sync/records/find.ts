import { calledBy } from "./columns";
import { plainQuery } from "./list";
import type { Store } from "./store";
import type { Query, RecordData, Requests } from "./types";

/** The server reads no longer search. */
const LONGEST = 200;

/** The search for a choice of a record, such as of the company that somebody works at. */
export function createFind({ store, requests }: { store: Store; requests: Requests }) {
  /** The records of these kinds that a search for this text finds, by their name. */
  async function findAny(all: string[], text: string) {
    const answers = await Promise.all(all.map((kind) => find(kind, text)));
    if (answers.length === 1) return answers[0];
    const known = answers.flatMap((answer) => answer ?? []);
    if (known.length < all.length) return undefined;
    const found = known.flatMap((answer) => answer.found);
    return {
      found: found.toSorted((a, b) => a.name.localeCompare(b.name, "en")),
      isAll: known.every(({ isAll }) => isAll),
    };
  }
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
    return { found: records.map((one) => ({ id: one.id, kind, name: calledBy(one) })), isAll };
  }
  /** The first rows of a list, asked for once, and how many it has. Nobody keeps it up to date. */
  async function firstOf(query: Query): Promise<{ rows: RecordData[]; count: number } | undefined> {
    const began = store.history();
    const list = await requests.list(plainQuery(query));
    if (!list || began !== store.history()) return undefined;
    store.take(list);
    return { rows: list.records, count: list.count };
  }
  /** Whom records of a kind can be about, in the order of the server. */
  async function subjects(kind: string, text: string) {
    const began = store.history();
    const answer = await requests.subjects(kind, text.slice(0, LONGEST));
    if (!answer || began !== store.history()) return undefined;
    store.take(answer);
    return answer.records.map((one) => ({ id: one.id, kind: one.kind, name: calledBy(one) }));
  }
  /** The first records of a kind whose name has words that begin with these. */
  async function findNamed(kind: string, text: string, limit: number) {
    const answer = await firstOf({ kind, named: text.slice(0, LONGEST), limit });
    if (!answer) return undefined;
    const { rows, count } = answer;
    return {
      found: rows.map((one) => ({ id: one.id, name: calledBy(one) })),
      isAll: count <= rows.length,
    };
  }
  return { find, findAny, firstOf, findNamed, subjects };
}
