import { cellOf, textOf, titleOf } from "@/sync/records/columns";
import type { Did } from "@/sync/records/steps";
import type { Change, Field, FieldType } from "@/sync/records/types";

/** What one of several is called. */
export const oneOf: Partial<Record<FieldType["type"], string>> = {
  ...{ email: "email address", phone: "phone number", domain: "domain", link: "company" },
};

type Edited = Extract<Change, { entry: "change" }>;
type Replaced = Edited["fields"][number];

/** One thing that a change did, in the pieces of a sentence about it. */
export type Part = {
  did: "changed" | "set" | "cleared" | "added" | "removed" | "made";
  /** The cell that shows it. */
  column: string;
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
export const small = (name: string) =>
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
      return [
        {
          did: "made",
          column: is.field,
          what,
          is: of,
          before: textOf(before),
          after: textOf(after),
        },
      ];
    });
  });
}
const turned = (field: string, { before, after }: Omit<Replaced, "field">): Replaced => ({
  ...{ field, before: after, after: before },
});
function single(is: Field, what: string, before: string, after: string): Part {
  const did = !after ? "cleared" : before ? "changed" : "set";
  return { did, column: is.field, what, is, before, after };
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
      return { ...single(line, "job title", ...titles), column: cellOf.title(is.field, to), at };
    }
    const part = {
      column: is.field,
      what,
      is,
      before: from,
      after: to,
      title: titleOf(after) ?? "",
    };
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

/** What an entry did, for the message once it is taken back. */
export function whatOf(entry: Change, fields: Field[] | undefined): Did {
  if (entry.entry === "save" || entry.count > 1) return { did: "save", records: entry.count };
  const { kind, record_id: id, what, undoes } = entry;
  if (undoes) return { did: "changed", kind, id };
  if (what === "added" || what === "deleted" || what === "restored") return { did: what, kind, id };
  const [first, ...others] = fields ? partsOf(entry, fields) : [];
  if (!first || others.length) return { did: "changed", kind, id };
  return { did: "edited", at: { kind, id, column: first.column } };
}

/** A value that was there before a change. */
export type Earlier = {
  /** Decides how it looks. */
  is: Field;
  text: string;
  /** The cell that shows it while it is there, and the one in which it comes back. */
  shows: string;
  comesBack: () => string;
};
/** What stood in these fields before a change. Which value was the main one is not among it. */
export function earlierIn({ fields: all }: Edited, fields: Field[], only: string[]): Earlier[] {
  return fields.flatMap((is) => {
    if (is.type === "main" || !only.includes(is.field)) return [];
    return all.flatMap(({ field, before, after }): Earlier[] => {
      const text = textOf(before);
      if (field !== is.field || !text) return [];
      if (!is.most) return [{ is, text, shows: field, comesBack: () => field }];
      const title = titleOf(before) ?? "";
      if (text !== textOf(after))
        return [
          {
            ...{ is, text, shows: cellOf.value(field, text) },
            comesBack: () => cellOf.added(field, title),
          },
        ];
      const [line, cell] = [
        { ...is, type: "text", longest: 200, lines: false } as const,
        cellOf.title(field, text),
      ];
      return title ? [{ is: line, text: title, shows: cell, comesBack: () => cell }] : [];
    });
  });
}

/** "340 changes" */
export const numbered = (count: number, one: string) =>
  `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;
