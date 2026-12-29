import type { Column, EditField, Field, FieldType, Kind, RecordData } from "./types";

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
  /** One more value. Each has a cell of its own, so that two can wait at once. A link has a title. */
  added: (field: string, title = "") => `${field}+${crypto.randomUUID()}${title && `#${title}`}`,
  /** Which of the values is the main one, for the field that says it. */
  chosen: (main: string) => `${main}!`,
  /** What somebody is at the record that a link leads to. Without an ID it is the main one. */
  title: (field: string, id = "") => `${field}#${id}`,
};

type Link = { id: string; job_title?: string | null };
type Values = Record<string, unknown>;

const valueOf = (record: RecordData, field: string) => (record as Values)[field] ?? null;
const listOf = (record: RecordData, field: string) =>
  (valueOf(record, field) as unknown[] | null) ?? [];

/** A value as somebody types or chooses it. Of a link it is the ID. */
export const textOf = (value: unknown): string => {
  if (value == null) return "";
  return typeof value === "object" ? (value as Link).id : String(value as string);
};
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

/** What somebody is at the record that a link leads to. */
export const titleOf = (value: unknown) => (value as Link | null)?.job_title ?? null;
const isEqual = (one: unknown, other: unknown) =>
  textOf(one) === textOf(other) &&
  (typeof one !== "object" || typeof other !== "object" || titleOf(one) === titleOf(other));

/** What is saved for this text. One that does not fit goes as it is, and the server refuses it. */
export function valueFrom({ type }: FieldType, text: string): unknown {
  const typed = text.trim();
  if (!typed) return null;
  if (type === "link") return { id: typed };
  if (type !== "number") return typed;
  // 12,000 and 12 000 are clear. 1,5 could be either, so somebody has to write it again.
  const isGrouped = /^-?\d{1,3}([, \u00a0]\d{3})+(\.\d+)?$/.test(typed);
  const number = Number(isGrouped ? typed.replace(/[, \u00a0]/g, "") : typed);
  return Number.isFinite(number) ? number : typed;
}

const changed = (all: EditField[]) => all.filter(({ saw, want }) => !isEqual(saw, want));

/** Whether the record says something else in this field than somebody saw and than they want. */
export function isClash(fields: Field[], now: RecordData, { field, saw, want }: EditField) {
  const is = fields.find((one) => one.field === field);
  const value = is?.most
    ? listOf(now, field).find((one) => isSame(is, textOf(one), textOf(saw ?? want)))
    : valueOf(now, field);
  return !isEqual(value ?? null, saw ?? null) && !isEqual(value ?? null, want ?? null);
}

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
    next[field] = before.toSpliced(from, gone, ...(want == null ? [] : [want]));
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
  const [before, next] = [find(old), valueFrom(is, want)];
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
    // A company that is there already keeps the job title.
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
  edit: (saw, want) =>
    changed([{ field: is.field, saw: valueOf(saw, is.field), want: valueFrom(is, want) }]),
});

/** What somebody is at one of the records that a field links to. */
function title(is: Field, main: Field | undefined, id: string): Column {
  const linkOf = (record: RecordData) => {
    const text = id || (main ? textOf(valueOf(record, main.field)) : "");
    const link = listOf(record, is.field).find((one) => textOf(one) === text) as Link | undefined;
    return link ?? (id ? { id } : undefined);
  };
  return {
    ...{ label: "Job title", is: { type: "text", longest: 200, lines: false } },
    ...{ of: is.field, fields: [is.field] },
    ...{ by: `${is.field}.job_title`, asks: `${is.field}.job_title` },
    ...{ through: main?.field ?? is.field },
    read: (record) => titleOf(linkOf(record)) ?? "",
    edit(saw, want) {
      const link = linkOf(saw);
      const isThere = link && textsOf(saw, is.field).includes(link.id);
      const next = want.trim() || null;
      if (!link || (!isThere && !next)) return [];
      return changed([
        {
          ...{ field: is.field, saw: isThere ? link : null },
          want: { id: link.id, ...(next && { job_title: next }) },
        },
      ]);
    },
  };
}

/** The cells that a table can have a column of: each field once, and its main value of several. */
export function cellsOf(kind: Kind, fields: Field[]): string[] {
  const own = Object.entries(kind.columns ?? {});
  const inside = own.flatMap(([, column]) => column.fields);
  return [
    ...own.map(([name]) => name),
    ...fields.flatMap((is) => {
      if (is.type === "main" || inside.includes(is.field)) return [];
      const main = fields.find((one) => one.type === "main" && one.of === is.field);
      return [...(is.parts?.length ? [cellOf.title(is.field)] : []), (main ?? is).field];
    }),
  ];
}

/** The cell with this name, or nothing if the kind has no such field. */
export function columnOf(kind: Kind, fields: Field[], name: string): Column | undefined {
  const own = kind.columns?.[name];
  if (own) return own;
  const [, field = "", mark, which = ""] = /^([\w.]+)(?:([=+!#])(.*))?$/s.exec(name) ?? [];
  const found = fields.find((one) => one.field === field);
  if (!found) return undefined;
  const is = found.type === "main" ? fields.find((one) => one.field === found.of)! : found;
  if (!is.most) return single(is, kind.labels?.[is.field]);
  const main = fields.find((one) => one.type === "main" && one.of === is.field);
  if (mark === "#") return title(is, main, which);
  const label = kind.labels?.[main?.field ?? is.field] ?? is.name;
  const by = (main ?? is).field;
  const column = { label, is, by, asks: is.field, of: is.field, ...(main && { main: main.field }) };
  if (mark === "=" || mark === "+") {
    const old = mark === "=" ? which : "";
    const job_title = mark === "+" ? which.split("#").slice(1).join("#") : "";
    /** Somebody comes to a company as what they were there. */
    const titled = (edit: EditField): EditField =>
      job_title && edit.field === is.field && !titleOf(edit.want)
        ? { ...edit, want: { ...(edit.want as Link), job_title } }
        : edit;
    return {
      ...{ ...column, fields: [is.field], isOne: true },
      read: (record) => textsOf(record, is.field).find((one) => old && isSame(is, one, old)) ?? "",
      edit: (saw, want) => replace({ is, main, isFirst: false }, saw, old, want).map(titled),
    };
  }
  const first = (record: RecordData) =>
    main ? textOf(valueOf(record, main.field)) : (textsOf(record, is.field)[0] ?? "");
  return {
    ...{ ...column, fields: [(main ?? is).field], read: first },
    edit: (saw, want) =>
      mark === "!" && main
        ? changed([{ field: main.field, saw: first(saw) || null, want: want || null }])
        : replace({ is, main, isFirst: true }, saw, first(saw), want),
  };
}
