import { textOf, titleOf } from "@/sync/records/columns";
import type { Change, Field } from "@/sync/records/types";
import { oneOf } from "./several";

type Edited = Extract<Change, { entry: "change" }>;
type Replaced = Edited["fields"][number];

/** One thing that a change did, in the pieces of a sentence about it. */
export type Part = {
  did: "changed" | "set" | "cleared" | "added" | "removed" | "made";
  /** What it is called in a sentence, such as "status" or "email address". */
  what: string;
  /** Decides how the values look. */
  is: Field;
  before: string;
  after: string;
  /** The record at which somebody has the job title that this is about. */
  at?: { kind: string; id: string };
  /** What somebody became at a company with the same change. */
  title?: string;
};

/** "Email addresses" within a sentence, and "LinkedIn" as it is. */
const small = (name: string) =>
  /[A-Z]/.test(name.slice(1)) ? name : name.charAt(0).toLowerCase() + name.slice(1);

/** What a change did, in the order of the fields. An undo did the opposite of what it took back. */
export function partsOf({ fields: all, undoes }: Edited, fields: Field[], only?: string[]) {
  const changed = undoes ? all.map(({ field, ...values }) => turned(field, values)) : all;
  const wanted = changed.filter(({ field }) => !only || only.includes(field));
  return fields.flatMap((is): Part[] => {
    const own = wanted.filter(({ field }) => field === is.field);
    if (is.most) return several(is, own);
    return own.flatMap(({ before, after }) => {
      if (is.type !== "main") {
        const what = small(is.name) + (is.type === "profile" ? " profile" : "");
        return [single(is, what, textOf(before), textOf(after))];
      }
      // It follows by itself when the values change, and then those say enough.
      const of = fields.find(({ field }) => field === is.of)!;
      if (wanted.some(({ field }) => field === is.of) || !after) return [];
      const what = `main ${oneOf[of.type] ?? "value"}`;
      return [{ did: "made", what, is: of, before: textOf(before), after: textOf(after) }];
    });
  });
}
const turned = (field: string, { before, after }: Omit<Replaced, "field">): Replaced => ({
  ...{ field, before: after, after: before },
});
function single(is: Field, what: string, before: string, after: string): Part {
  const did = !after ? "cleared" : before ? "changed" : "set";
  return { did, what, is, before, after };
}
function several(is: Field, own: Replaced[]): Part[] {
  const what = oneOf[is.type] ?? "value";
  const [added, removed] = [own.filter((one) => !one.before), own.filter((one) => !one.after)];
  // Another value in the place of one is saved as two.
  if (own.length === 2 && added.length === 1 && removed.length === 1)
    return [
      {
        ...single(is, what, textOf(removed[0]!.before), textOf(added[0]!.after)),
        title: titleOf(added[0]!.after) ?? "",
      },
    ];
  return own.map(({ before, after }) => {
    const [from, to] = [textOf(before), textOf(after)];
    if (from && from === to) {
      const at = { kind: is.type === "link" ? is.kind : "", id: to };
      const line = { ...is, type: "text", longest: 200, lines: false } as const;
      const titles = [titleOf(before) ?? "", titleOf(after) ?? ""] as const;
      return { ...single(line, "job title", ...titles), at };
    }
    const part = { what, is, before: from, after: to, title: titleOf(after) ?? "" };
    return { ...part, did: from && to ? "changed" : to ? "added" : "removed" };
  });
}

/** The records that an entry names. */
export function namedIn(entry: Change) {
  if (entry.entry === "save") return entry.records.map(({ id }) => id);
  const links = entry.fields.flatMap(({ before, after }) =>
    [before, after].flatMap((value) =>
      typeof value === "object" && value !== null ? [textOf(value)] : [],
    ),
  );
  return [entry.record_id, ...links];
}
