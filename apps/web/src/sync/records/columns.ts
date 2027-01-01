import { readMoney, typeMoney, type Money } from "@/lib/amounts";
import { leadsTo, newText } from "./newcomers";
import type {
  Column,
  EditField,
  Field,
  FieldPart,
  FieldType,
  Kind,
  Option,
  RecordData,
} from "./types";

/**
 * What each cell of a record shows, and what an edit there changes. It follows from the
 * description of the field, so nobody writes it for a field of their own.
 *
 * A cell is named like its field. Of a field with several values, such as `emails`, the first
 * cell is about the main one, and is called `main_email` or just `emails`. The others have a cell
 * for each value, because each one is changed by itself.
 */
export const cellOf = {
  /** One value of several, as it is saved now. */
  value: (field: string, value: string) => `${field}=${value}`,
  /**
   * One more value. Each has a cell of its own, so that two can wait at once. `says` is what a
   * link says beside where it leads.
   */
  added: (field: string, says: Said = {}) =>
    `${field}+${crypto.randomUUID()}${Object.keys(says).length ? `#${JSON.stringify(says)}` : ""}`,
  /** All values together. */
  all: (field: string) => `${field}*`,
  /** Which of the values is the main one, for the field that says it. */
  chosen: (main: string) => `${main}!`,
  /**
   * What a link says, such as `companies.job_title`, by the `field` of the part. Without the ID of
   * the record that it leads to, it is about the main one, or else the first.
   */
  part: (field: string, id = "") => `${field}${id && `#${id}`}`,
};

/** Signs that turn the letters after them around, so "offer[turn]fdp.exe" looks like a PDF. */
const turns = /[\u202a-\u202e\u2066-\u2069]/g;
/** What people call a record. Some have only an address, and few not even that. */
export const calledBy = (record: Pick<RecordData, "name"> & { main_email?: string }) =>
  (record.name || record.main_email || "").replace(turns, "");

/** What a link says about both ends, by what the link calls it. */
type Said = Record<string, unknown>;
/** One that nobody has yet has its name under `new`, and no ID. */
type Link = Said & { id?: string; new?: string; place?: number };
type Values = Record<string, unknown>;

const valueOf = (record: RecordData, field: string) => (record as Values)[field] ?? null;
/** All values of a field, also of one that has no more than one. */
const listOf = (record: RecordData, field: string) =>
  [valueOf(record, field) ?? []].flat() as unknown[];

/** Money is the only value with a currency. */
const isMoney = (value: object): value is Money => "currency" in value;
/** A value as somebody types or chooses it. Of a link it is the ID, or see `newText`. */
export const textOf = (value: unknown): string => {
  if (value == null) return "";
  if (typeof value !== "object") return String(value as string);
  if (isMoney(value)) return typeMoney(value);
  // How many days that is by now is for whoever shows it.
  if ("since" in value) return String(value.since);
  const { id = "", new: name } = value as Link;
  return name === undefined ? id : newText(name);
};
/**
 * A value in words. The history has only the first ones of a long text, which are never the text
 * itself: nobody can put them back.
 */
export const wordsIn = (value: unknown): string =>
  isInPart(value) ? firstWords(value.excerpt || "…") : textOf(value);
export const isInPart = (value: unknown): value is { partial: true; excerpt?: string } =>
  typeof value === "object" && value !== null && "partial" in value;
/** So many letters of a long text stand in a sentence. */
export const LONG = 80;
/** The beginning of the first line, with a sign that there is more. */
export function firstWords(text: string) {
  const line = text.split("\n", 1)[0]!.slice(0, LONG);
  return line === text ? text : `${line.trimEnd()}…`;
}
/** The kinds to which a link can lead. */
export const kindsOf = (is: Extract<FieldType, { type: "link" }>) =>
  is.kinds?.length ? is.kinds : [is.kind];
/** The same for each of several values. */
export const textsOf = (record: RecordData, field: string) => listOf(record, field).map(textOf);

/** By what one of several values is found, however it is written. `field/value.rs` decides it. */
function keyOf({ type }: FieldType, text: string) {
  if (type === "phone") return text.replace(/\D/g, "").replace(/^00/, "");
  const small = text.trim().toLowerCase();
  if (type !== "domain") return small;
  return small
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/[/?#].*$/, "");
}
const isSame = (is: FieldType, one: string, other: string) => keyOf(is, one) === keyOf(is, other);

/** The options that somebody can choose: none that the team removed, but those that are there. */
export const offered = (options: Option[], ...now: string[]) =>
  options.filter(({ id, removed }) => !removed || now.includes(id));

/** What a link says in this part, or nothing. */
export const saidIn = ({ called }: FieldPart, value: unknown) =>
  textOf((value as Link | null)?.[called]);
/**
 * The same words at both ends. Its place and its kind count only where both know them, as the
 * server gives it a place, and an ID is enough to find the other record.
 */
function isEqual(one: unknown, other: unknown) {
  if (textOf(one) !== textOf(other)) return false;
  if (typeof one !== "object" || typeof other !== "object" || !one || !other) return true;
  // The text of an amount has every part of it. Only the server says the total.
  if (isMoney(one)) return true;
  const [a, b] = [one as Link, other as Link];
  return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((key) =>
    (key === "place" || key === "kind") && (a[key] == null || b[key] == null)
      ? true
      : textOf(a[key]) === textOf(b[key]),
  );
}

/**
 * What is saved for this text. One that does not fit goes as it is, and the server refuses it. An
 * amount without a currency stays in that of the one before it.
 */
export function valueFrom(is: FieldType, text: string, before?: unknown): unknown {
  const { type } = is;
  const typed = text.trim();
  if (!typed) return null;
  if (type === "link") return leadsTo(typed);
  if (type === "money") {
    const read = readMoney(typed);
    if (typeof read === "string") return typed;
    return { currency: currencyOf(is, before), ...read };
  }
  if (type !== "number") return typed;
  // 12,000 and 12 000 are clear. 1,5 could be either, so somebody has to write it again.
  const isGrouped = /^-?\d{1,3}([, \u00a0]\d{3})+(\.\d+)?$/.test(typed);
  const number = Number(isGrouped ? typed.replace(/[, \u00a0]/g, "") : typed);
  return Number.isFinite(number) ? number : typed;
}

/** The currency of an amount that says none. */
export const currencyOf = (is: Extract<FieldType, { type: "money" }>, before: unknown) =>
  (before as Money | null | undefined)?.currency ?? is.currencies[0] ?? "";

const changed = (all: EditField[]) => all.filter(({ saw, want }) => !isEqual(saw, want));

/** Whether the record says something else in this field than somebody saw and than they want. */
export function isClash(fields: Field[], now: RecordData, { field, saw, want }: EditField) {
  const is = fields.find((one) => one.field === field);
  const value = is?.most
    ? listOf(now, field).find((one) => isSame(is, textOf(one), textOf(saw ?? want)))
    : valueOf(now, field);
  return !isEqual(value ?? null, saw ?? null) && !isEqual(value ?? null, want ?? null);
}

/** Those without a place are new, and stand behind the others. */
const inOrder = (links: Link[]) =>
  links.toSorted((one, other) => (one.place ?? Infinity) - (other.place ?? Infinity) || 0);

/** The record with these edits in it. */
export function edited(fields: Field[], record: RecordData, edits: EditField[]): RecordData {
  if (!edits.length) return record;
  const next: Values = { ...record };
  /** Where a value was that another one replaces. */
  const holes: Record<string, number> = {};
  for (const { field, saw, want } of edits) {
    const is = fields.find((one) => one.field === field);
    if (!is?.most) {
      next[field] = want ?? undefined;
      continue;
    }
    const before = (next[field] as unknown[] | undefined) ?? [];
    const place = before.findIndex((one) => isSame(is, textOf(one), textOf(saw ?? want)));
    const [from, gone] = place < 0 ? [holes[field] ?? before.length, 0] : [place, 1];
    if (want == null) holes[field] = from;
    const all = before.toSpliced(from, gone, ...(want == null ? [] : [want]));
    next[field] = is.type === "link" && is.ordered ? inOrder(all as Link[]) : all;
  }
  // Whoever has several always has a main one. The server takes the next one like this too.
  for (const main of fields) {
    if (main.type !== "main") continue;
    const of = fields.find((one) => one.field === main.of)!;
    const all = textsOf(next as RecordData, main.of);
    const now = textOf(next[main.field]);
    next[main.field] = all.find((one) => isSame(of, one, now)) ?? all[0];
  }
  return next as RecordData;
}

/** Put another value in the place of `old`, which is the main one then if that was. */
function replace(
  { is, main, isFirst }: { is: Field; main: Field | undefined; isFirst: boolean },
  saw: RecordData,
  old: string,
  want: string,
) {
  const all = listOf(saw, is.field);
  const find = (text: string) => all.find((one) => text && isSame(is, textOf(one), text)) ?? null;
  const before = find(old);
  const place = (before as Link | null)?.place;
  let next = valueFrom(is, want);
  // Another one in an order stands where the last one stood.
  if (next && is.type === "link" && is.ordered && place != null)
    next = { ...(next as Link), place };
  const now = main ? textOf(valueOf(saw, main.field)) : "";
  const leads =
    main && (isFirst || (old && now && isSame(is, now, old)))
      ? [{ field: main.field, saw: now || null, want: textOf(next) || null }]
      : [];
  if (textOf(before) === textOf(next)) return [];
  // Another spelling is the same value.
  if (before && next && isSame(is, textOf(before), textOf(next)))
    return [{ field: is.field, saw: before, want: next }, ...leads];
  const there = find(textOf(next));
  return changed([
    ...(before ? [{ field: is.field, saw: before, want: null }] : []),
    // One that is there already keeps what the link says.
    ...(next
      ? [{ field: is.field, saw: there, want: is.type === "link" ? (there ?? next) : next }]
      : []),
    ...leads,
  ]);
}

/** A field with one value. */
const single = (is: Field, label = is.name): Column => ({
  ...{ label, is, needed: is.needed, made: is.made, fields: [is.field] },
  ...{ by: is.field, asks: is.field },
  read: (record) => textOf(valueOf(record, is.field)),
  edit(saw, want) {
    const before = valueOf(saw, is.field);
    return changed([{ field: is.field, saw: before, want: valueFrom(is, want, before) }]);
  },
});

/** What a link says in one of its parts, about the record with this ID, the main one or the first. */
function partOf(is: Field, part: FieldPart, main: Field | undefined, id: string): Column {
  const linkOf = (record: RecordData) => {
    const all = listOf(record, is.field) as Link[];
    const text = id || (main ? textOf(valueOf(record, main.field)) : textOf(all[0]));
    return all.find((one) => textOf(one) === text) ?? (id ? (leadsTo(id) as Link) : undefined);
  };
  return {
    ...{ label: part.name, is: part, part, fields: [is.field] },
    ...{ by: part.field, asks: part.field, through: main?.field ?? is.field },
    ...(is.type === "link" && { needs: is.kind }),
    ...(is.most && { of: is.field }),
    read: (record) => saidIn(part, linkOf(record)),
    edit(saw, want) {
      const link = linkOf(saw);
      const isThere = link && textsOf(saw, is.field).includes(textOf(link));
      const next = valueFrom(part, want);
      if (!link || (!isThere && next === null)) return [];
      const { [part.called]: _, ...others } = link;
      return changed([
        {
          ...{ field: is.field, saw: isThere ? link : null },
          want: next === null ? others : { ...others, [part.called]: next },
        },
      ]);
    },
  };
}

/** The lines of a cell with all values, each of which is one of them. */
export const linesOf = (text: string) => text.split("\n").filter(Boolean);
/** All links of a field that has no main one. Whoever is new stands behind the others. */
const allOf = (is: Field, label: string): Column => ({
  ...{ label, is, fields: [is.field], by: is.field, asks: is.field, of: is.field, isAll: true },
  read: (record) => textsOf(record, is.field).join("\n"),
  edit(saw, want) {
    const [before, next] = [listOf(saw, is.field), new Set(linesOf(want))];
    const there = before.map(textOf);
    return [
      ...before
        .filter((one) => !next.has(textOf(one)))
        .map((one) => ({ field: is.field, saw: one, want: null })),
      ...[...next]
        .filter((text) => !there.includes(text))
        .map((text) => ({ field: is.field, saw: null, want: valueFrom(is, text) })),
    ];
  },
});

/** The cells that a table can have a column of: each field once, and its main value of several. */
export function cellsOf(kind: Kind, fields: Field[]): string[] {
  const own = Object.entries(kind.columns ?? {});
  const inside = own.flatMap(([, column]) => column.fields);
  return [
    ...own.map(([name]) => name),
    ...fields.flatMap((is) => {
      if (is.type === "main" || inside.includes(is.field)) return [];
      const main = fields.find((one) => one.type === "main" && one.of === is.field);
      const parts = (is.parts ?? []).map((part) => cellOf.part(part.field));
      // What a link says stands before the main one, such as a job title before its company, and
      // after all of them where none is the main one.
      return main ? [...parts, main.field] : [is.field, ...parts];
    }),
  ];
}

/**
 * Whether the record is there in part and this cell shows a text that was left out. That is not an
 * empty text, and nobody can say what is in it before all of the record is read.
 */
export const isLeftOut = (fields: Field[], record: RecordData, column: Column) =>
  !!record.partial &&
  column.fields.some(
    (name) =>
      !(name in record) && fields.some((is) => is.field === name && is.type === "text" && is.lines),
  );

const isNamed = (field: string) => (part: FieldPart) => part.field === field;
/**
 * The cell with this name, or nothing if the kind has no such field. `kindOf` says of which kind
 * the record with an ID is, for a link that can lead to several.
 */
export function columnOf(
  kind: Kind,
  fields: Field[],
  name: string,
  kindOf: (id: string) => string | undefined = () => undefined,
): Column | undefined {
  const column = cellNamed(kind, fields, name);
  const is = fields.find(({ field }) => field === column?.fields[0]);
  if (!column || is?.type !== "link" || !is.kinds?.length) return column;
  /** The server has to hear the kind with the ID. */
  const withKind = (edit: EditField): EditField => {
    const { id, kind = id && kindOf(id) } = (edit.want ?? {}) as Link & { kind?: string };
    return kind ? { ...edit, want: { kind, ...(edit.want as Link) } } : edit;
  };
  return { ...column, edit: (saw, want) => column.edit(saw, want).map(withKind) };
}
function cellNamed(kind: Kind, fields: Field[], name: string): Column | undefined {
  const own = kind.columns?.[name];
  if (own) return own;
  const [, field = "", mark, which = ""] = /^([\w.]+)(?:([=+!#*])(.*))?$/s.exec(name) ?? [];
  const found = fields.find((one) => one.field === field || one.parts?.some(isNamed(field)));
  if (!found) return undefined;
  const is = found.type === "main" ? fields.find((one) => one.field === found.of)! : found;
  const main = fields.find((one) => one.type === "main" && one.of === is.field);
  const part = is.parts?.find(isNamed(field));
  if (part) return partOf(is, part, main, which);
  const said = mark === "+" && which.includes("#") ? which.slice(which.indexOf("#") + 1) : "";
  /** Somebody comes back to a company as what they were there. */
  const saying = (edits: EditField[]) =>
    said
      ? edits.map((edit) =>
          edit.field === is.field && edit.want
            ? { ...edit, want: { ...(JSON.parse(said) as Said), ...(edit.want as Link) } }
            : edit,
        )
      : edits;
  if (!is.most) {
    const column = single(is, kind.labels?.[is.field]);
    return {
      ...column,
      needed: is.needed || !!kind.needed?.includes(is.field),
      edit: (saw, want) => saying(column.edit(saw, want)),
    };
  }
  const label = kind.labels?.[main?.field ?? is.field] ?? is.name;
  if (mark === "*") return allOf(is, label);
  const by = (main ?? is).field;
  const column = { label, is, by, asks: is.field, of: is.field, ...(main && { main: main.field }) };
  if (mark === "=" || mark === "+") {
    const old = mark === "=" ? which : "";
    return {
      ...{ ...column, fields: [is.field], isOne: true },
      read: (record) => textsOf(record, is.field).find((one) => old && isSame(is, one, old)) ?? "",
      edit: (saw, want) => saying(replace({ is, main, isFirst: false }, saw, old, want)),
    };
  }
  const first = (record: RecordData) =>
    main ? textOf(valueOf(record, main.field)) : (textsOf(record, is.field)[0] ?? "");
  return {
    ...{ ...column, fields: [(main ?? is).field], read: first },
    ...(is.type === "link" && !main && { all: cellOf.all(is.field) }),
    edit: (saw, want) =>
      mark === "!" && main
        ? changed([{ field: main.field, saw: first(saw) || null, want: want || null }])
        : replace({ is, main, isFirst: true }, saw, first(saw), want),
  };
}
