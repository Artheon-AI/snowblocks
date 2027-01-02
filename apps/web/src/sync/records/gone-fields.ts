import { createColumns } from "./known-columns";
import type { At } from "./edits";
import type { By, Column, Field, Kind, Requests } from "./types";

/** A field of the team that somebody deleted while this page had it. */
export type GoneField = {
  kind: string;
  field: Field;
  /** Who deleted it, once that is known. */
  by?: By | undefined;
  /** It is not in the trash any more either. */
  isErased?: boolean;
};
/** So many pages of the history are read to find out who deleted one. */
const PAGES = 4;

/**
 * Remembers each field that goes while the page has it, for whoever typed something there. It is
 * forgotten once the field is back.
 */
export function createGoneFields({
  kinds,
  fields,
  kindOf,
  history,
  told,
}: {
  kinds: Kind[];
  fields: ReadonlyMap<string, Field[]>;
  /** The kind of a record that is there. */
  kindOf: (id: string) => string | undefined;
  history: Requests["history"];
  /** Something else is known of one of them. */
  told: () => void;
}) {
  const gone = new Map<string, Map<string, GoneField>>();
  /** Those whose history was read, or is. */
  const asked = new WeakSet<Field>();
  /** What the records of each kind could say, with the fields that are gone. */
  const all = new Map<string, Field[]>();
  const having = (kind: string) => all.get(kind) ?? fields.get(kind);
  const column = createColumns({
    kinds,
    fields: { get: having, has: (kind) => fields.has(kind) },
    kindOf,
  });
  function of({ kind, column: name }: Pick<At, "kind" | "column">): GoneField | undefined {
    const is = column({ kind, column: name });
    if (is?.via) return of(is.via);
    const own = gone.get(kind);
    if (!own?.size) return undefined;
    return own.get(name) ?? (is && own.get(is.asks));
  }
  function put(one: GoneField) {
    gone.get(one.kind)!.set(one.field.field, one);
    told();
  }
  /** Learn from the history who deleted it. It names everybody, and the last change first. */
  async function findOut({ kind, field }: GoneField) {
    asked.add(field);
    let cursor: string | undefined;
    for (let page = 0; page < PAGES; page++) {
      const answer = await history({}, cursor);
      const now = gone.get(kind)?.get(field.field);
      // It came back meanwhile, or the next one who looks asks again.
      if (!answer || now?.field !== field) return void asked.delete(field);
      const entry = answer.entries.find(
        (entry) =>
          "shape" in entry &&
          entry.shape?.fields?.some(({ id, what }) => id === field.id && what === "removed"),
      );
      if (entry)
        return put({ ...now, by: { person: entry.person ?? null, agent: entry.agent ?? null } });
      if (!answer.next) return;
      cursor = answer.next;
    }
  }
  return {
    /** The server said which fields a kind has. Gives whether some went, and whether some came back. */
    learned(kind: string, before: Field[] | undefined, now: Field[]) {
      const isThere = (one: Field) => now.some(({ field }) => field === one.field);
      const own = gone.get(kind) ?? new Map<string, GoneField>();
      gone.set(kind, own);
      const back = [...own.values()].filter(({ field }) => isThere(field));
      back.forEach(({ field }) => own.delete(field.field));
      const went = (before ?? []).filter((one) => one.own_type && !isThere(one));
      went.forEach((field) => own.set(field.field, { kind, field }));
      if (own.size) all.set(kind, [...now, ...[...own.values()].map(({ field }) => field)]);
      else all.delete(kind);
      return { went: went.length > 0, back: back.length > 0 };
    },
    /** What the records of a kind can say, and could until somebody deleted it. */
    fields: having,
    /** What a cell is about, also while its field is gone. */
    column: (at: Pick<At, "kind" | "column">): Column | undefined => column(at),
    of,
    /** Whether the team added the field of a cell, and can delete it. */
    isOfTeam: (at: Pick<At, "kind" | "column">) =>
      having(at.kind)?.some((one) => one.own_type && one.field === column(at)?.asks) ?? false,
    /** The same, for whoever says who deleted it. */
    look: (at: Pick<At, "kind" | "column">) => {
      const one = of(at);
      if (one && !asked.has(one.field)) void findOut(one);
      return one;
    },
    /** Nobody can bring it back any more. */
    erased: (kind: string, id: string) => {
      const one = [...(gone.get(kind)?.values() ?? [])].find(({ field }) => field.id === id);
      if (one && !one.isErased) put({ ...one, isErased: true });
    },
    clear() {
      gone.clear();
      all.clear();
    },
  };
}
