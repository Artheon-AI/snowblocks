import { cellOf, isInPart, linesOf, saidIn, textOf, wordsIn } from "@/sync/records/columns";
import { fieldsOf } from "@/sync/records/entries";
import { isSeveral } from "@/sync/records/reading";
import type { Did } from "@/sync/records/steps";
import type { Change, Field, FieldPart, FieldType, RunValue, Words } from "@/sync/records/types";

const ones: Partial<Record<FieldType["type"], string>> = {
  ...{ email: "email address", phone: "phone number", domain: "domain" },
};
/** What one of several is called. */
export const oneOf = (is: FieldType) => (is.type === "link" ? is.kind : (ones[is.type] ?? "value"));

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
  is: Field | FieldPart;
  before: string;
  after: string;
  /** These are only the first words of a long text, and nobody can put them back. */
  isInPart?: boolean;
  /** Where the link leads, if this is about what it says. */
  at?: { kind: string; id: string };
  /** What a new link says, such as what somebody became at a company with the same change. */
  says?: Said[];
  /** The sentence that it has of its own, see `Words`. */
  own?: string | undefined;
  /** What else the same change said of it, with what stands before it. */
  along?: { before: string; is: Field; text: string }[];
};
type Said = { is: FieldPart; text: string };
/** Everything that a link says. */
const saysOf = ({ parts = [] }: Field, link: unknown): Said[] =>
  parts.flatMap((is) => {
    const text = saidIn(is, link);
    return text ? [{ is, text }] : [];
  });

/** What stands between a part of a link and the record that it leads to, as in "job title at Berg". */
export const betweenOf = ({ reads }: FieldPart) =>
  /^\{part\}(.+)\{record\}$/.exec(reads)?.[1]!.trim() ?? "for";

/** "Email addresses" within a sentence, and "LinkedIn" as it is. */
export const small = (name: string) =>
  /[A-Z]/.test(name.slice(1)) ? name : name.charAt(0).toLowerCase() + name.slice(1);

/** What a field is called that nobody can name any more. */
export const nameless = "a field that is gone";

/** One value that an agent changed, as `partsOf` reads it. */
export const changeOf = ({ parts }: RunValue): Pick<Edited, "fields" | "undoes"> => ({
  fields: parts,
});

/** What a change did, in the order of the fields. An undo did the opposite of what it took back. */
export function partsOf(
  { fields: all, undoes }: Pick<Edited, "fields" | "undoes">,
  fields: Field[],
  words: Record<string, Words> = {},
  only?: string[],
): Part[] {
  const changed = undoes ? all.map(({ field, ...values }) => turned(field, values)) : all;
  const wanted = changed.filter(({ field }) => !only || only.includes(field));
  const parts = piecesOf(wanted, fields).map((part): Part => {
    const own = words[part.column];
    if (!own || part.at) return part;
    const { did, what } = part;
    const said = did === "set" || did === "changed" || did === "cleared" ? own[did] : undefined;
    return { ...part, what: own.what ?? what, own: said, along: [] };
  });
  // Why a deal was lost is said with the move that lost it, and is no change of its own.
  for (const main of parts)
    for (const [field, before] of Object.entries(words[main.column]?.along ?? {})) {
      const at = parts.findIndex(({ column }) => column === field);
      const { after = "", is } = parts[at] ?? {};
      if (!is || !("field" in is) || (after && before === "" && after !== main.before)) continue;
      parts.splice(at, 1);
      if (after && before) main.along!.push({ before, is: is as Field, text: after });
    }
  return parts;
}
function piecesOf(wanted: Replaced[], fields: Field[]) {
  return fields.flatMap((is): Part[] => {
    const own = wanted.filter(({ field }) => field === is.field);
    if (is.most) return several(is, own);
    return own.flatMap(({ before, after }) => {
      if (is.type !== "main") {
        if (isSameLink(is, before, after)) return saidOtherwise(is, before, after);
        const what = small(is.name) + (is.type === "profile" ? " profile" : "");
        return [
          {
            ...single(is, what, wordsIn(before), wordsIn(after)),
            says: saysOf(is, after),
            ...([before, after].some(isInPart) && { isInPart: true }),
          },
        ];
      }
      // It follows by itself when the values change, and then those say enough.
      const of = fields.find(({ field }) => field === is.of)!;
      if (wanted.some(({ field }) => field === is.of) || !after) return [];
      const what = `main ${oneOf(of)}`;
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
function single(is: Part["is"], what: string, before: string, after: string): Part {
  const did = !after ? "cleared" : before ? "changed" : "set";
  return { did, column: is.field, what, is, before, after };
}
/** Whether a link still leads to the same record, so that it only says something else. */
const isSameLink = (is: Field, before: unknown, after: unknown) =>
  is.type === "link" && !!textOf(before) && textOf(before) === textOf(after);
function saidOtherwise(is: Field, before: unknown, after: unknown): Part[] {
  const id = textOf(after);
  return (is.parts ?? []).flatMap((part) => {
    const [from, to] = [saidIn(part, before), saidIn(part, after)];
    if (from === to) return [];
    const at = { kind: kindIn(after) ?? (is.type === "link" ? is.kind : ""), id };
    return { ...single(part, small(part.name), from, to), column: cellOf.part(part.field, id), at };
  });
}
/** Of which kind the other record is, where a link can lead to several. */
const kindIn = (link: unknown) => (link as { kind?: string } | null | undefined)?.kind;
function several(is: Field, own: Replaced[]): Part[] {
  if (isSeveral(is)) return choices(is, own);
  const what = oneOf(is);
  const [added, removed] = [own.filter((one) => !one.before), own.filter((one) => !one.after)];
  const whatOne = (value: unknown) => (is.type === "link" && kindIn(value)) || what;
  const isOneKind = kindIn(added[0]?.after) === kindIn(removed[0]?.before);
  // Another value in the place of one is saved as two.
  if (own.length === 2 && added.length === 1 && removed.length === 1)
    return [
      {
        ...single(
          is,
          isOneKind ? whatOne(added[0]!.after) : what,
          textOf(removed[0]!.before),
          textOf(added[0]!.after),
        ),
        says: saysOf(is, added[0]!.after),
      },
    ];
  return own.flatMap(({ before, after }) => {
    if (isSameLink(is, before, after)) return saidOtherwise(is, before, after);
    const [from, to] = [textOf(before), textOf(after)];
    const part = {
      column: is.field,
      what: whatOne(after ?? before),
      is,
      before: from,
      after: to,
      says: saysOf(is, after),
    };
    return { ...part, did: from && to ? "changed" : to ? "added" : "removed" };
  });
}

/** "added North, South to the markets". They are chosen together, and each is saved by itself. */
function choices(is: Field, own: Replaced[]): Part[] {
  const what = small(is.name);
  const all = (key: "before" | "after") => own.map((one) => textOf(one[key])).filter(Boolean);
  const [added, removed] = [all("after"), all("before")].map((ids) => ids.join("\n"));
  const part = { column: is.field, what, is };
  return [
    ...(added
      ? [
          {
            ...part,
            did: "added" as const,
            before: "",
            after: added,
            own: `added {to} to the ${what}{of}`,
          },
        ]
      : []),
    ...(removed
      ? [
          {
            ...part,
            did: "removed" as const,
            ...{ before: removed, after: "", own: `removed {from} from the ${what}{of}` },
          },
        ]
      : []),
  ];
}

/** The records that an entry names. */
export function namedIn(entry: Change) {
  if (entry.entry === "options") return [];
  if (entry.entry === "save") return entry.records.map(({ id }) => id);
  const links = entry.fields.flatMap(({ before, after }) =>
    [before, after].flatMap((value) =>
      typeof value === "object" && value !== null && "id" in value ? [textOf(value)] : [],
    ),
  );
  return [entry.record_id, ...links];
}

/** What an entry did, for the message once it is taken back. */
export function whatOf(
  entry: Change,
  fields: Field[] | undefined,
  words?: Record<string, Words>,
): Did {
  const [option] = entry.options ?? [];
  if (option) {
    const { list, name, what: did, fields: all, to, empty } = option;
    const isMove = did === "restored" || all.every(({ field }) => field === "place");
    const what = did === "edited" || did === "restored" ? (isMove ? "moved" : "edited") : did;
    return {
      did: "option",
      list,
      name,
      what,
      records: entry.count,
      gave: to?.name,
      isEmpty: empty,
    };
  }
  const [field] = fieldsOf(entry);
  if (field) {
    const { kind, name, what } = field;
    const isKnown = what === "added" || what === "removed" || what === "restored";
    return { did: "field", kind, name, what: isKnown ? what : "edited" };
  }
  if (entry.entry !== "change" || entry.count > 1) return { did: "save", records: entry.count };
  const { kind, record_id: id, what, undoes } = entry;
  if (undoes) return { did: "changed", kind, id };
  if (what === "added" || what === "deleted" || what === "restored") return { did: what, kind, id };
  const [first, ...others] = fields ? partsOf(entry, fields, words) : [];
  if (!first || others.length) return { did: "changed", kind, id };
  return { did: "edited", at: { kind, id, column: first.column } };
}

/** A value that was there before a change. */
export type Earlier = {
  /** Decides how it looks. */
  is: Field | FieldPart;
  text: string;
  /** It is what a link said, and not where it led. */
  isPart?: boolean;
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
      const says = saysOf(is, before);
      if (isSameLink(is, before, after))
        return says.flatMap((said) => {
          if (said.text === saidIn(said.is, after)) return [];
          const cell = cellOf.part(said.is.field, text);
          return [{ ...said, isPart: true, shows: cell, comesBack: () => cell }];
        });
      const said = Object.fromEntries(says.map((one) => [one.is.called, one.text]));
      const again = () => cellOf.added(field, said);
      if (!is.most)
        return [{ is, text, shows: field, comesBack: says.length ? again : () => field }];
      return [{ is, text, shows: cellOf.value(field, text), comesBack: again }];
    });
  });
}

/**
 * What stood in a field with several choices before each of these changes, the newest first. The
 * history says only which ones came and went, so this goes back from what is there `now`.
 */
export function choicesBefore(
  entries: Pick<Edited, "fields" | "undoes">[],
  is: Field,
  now: string,
) {
  const chosen = new Set(linesOf(now));
  return entries.map(({ fields, undoes }) => {
    const own = fields
      .filter(({ field }) => field === is.field)
      .map((one) => (undoes ? { before: one.after, after: one.before } : one));
    for (const { after } of own) chosen.delete(textOf(after));
    for (const { before } of own) if (before != null) chosen.add(textOf(before));
    return inOrderOf(is, [...chosen]);
  });
}
/** The text of these choices, in the order of the options. */
export function inOrderOf(is: FieldType, ids: string[]) {
  const all = is.type === "choice" ? is.options.map(({ id }) => id) : [];
  return all.filter((id) => ids.includes(id)).join("\n");
}

/** "340 changes" */
export const numbered = (count: number, one: string) =>
  `${count.toLocaleString("en")} ${one}${count === 1 ? "" : "s"}`;
/** "a, b and c" */
export const inWords = (all: string[]) =>
  all.length < 2 ? all.join("") : `${all.slice(0, -1).join(", ")} and ${all.at(-1)!}`;
