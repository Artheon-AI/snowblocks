import type { Store } from "./store";
import type { By, Change, EditField, History, Requests } from "./types";

/** A cell. */
type At = { kind: string; id: string; column: string };

/** Who changed what this person wanted to change too. */
export function createAuthors({
  store,
  history,
  changed,
}: {
  store: Pick<Store, "get">;
  history: Requests["history"];
  /** It is known now who changed a cell of this record. */
  changed: (id: string) => void;
}) {
  /** Who made a record another one in a cell, by the version that they made. */
  const authors = new Map<string, By | undefined>();
  const keyOf = ({ id, column }: At) => `${id} ${column} ${String(store.get(id)?.version)}`;
  return {
    of: (at: At) => authors.get(keyOf(at)),
    /** Learn who changed the fields of a conflict. */
    async find(at: At, fields: EditField[]) {
      const key = keyOf(at);
      if (authors.has(key)) return;
      // Asked once for each version, however often the cell is drawn.
      authors.set(key, undefined);
      const names = fields.map(({ field }) => field);
      const answer = await history({ kind: at.kind, id: at.id, fields: names });
      if (!answer) return void authors.delete(key);
      authors.set(key, authorOf(answer.entries, names));
      changed(at.id);
    },
    clear: () => authors.clear(),
  };
}

/** Who changed one of these fields last. */
function authorOf(history: History["entries"], fields: string[]) {
  const last = history.find(
    (entry): entry is Extract<Change, { entry: "change" }> =>
      entry.entry === "change" && entry.fields.some(({ field }) => fields.includes(field)),
  );
  // Nobody for what the server did by itself.
  return last?.person ? last : undefined;
}
