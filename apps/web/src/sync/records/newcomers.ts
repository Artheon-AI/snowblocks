import type { Adding, EditField, Field, Known, ReplacedField } from "./types";

/**
 * Somebody whom a link leads to and nobody has yet. In a cell it is a text like the ID of anybody
 * else, with the name behind a mark that nobody can type. The save adds them, or finds who has the
 * name by then, and its answer has the ID.
 */
const MARK = "new\u0000";

export const newText = (name: string) => `${MARK}${name}`;
/** The name of a new one, or nothing for everybody who is there. */
export const newName = (text: string) =>
  text.startsWith(MARK) ? text.slice(MARK.length) : undefined;

/** Where a link leads, as the server takes it. */
export function leadsTo(text: string): { id: string } | { new: string } {
  const name = newName(text);
  return name === undefined ? { id: text } : { new: name };
}
/** The same for an option, which is its ID alone once it is there. */
export const chosen = (text: string): string | { new: string } => {
  const name = newName(text);
  return name === undefined ? text : { new: name };
};
/** Whether a save adds somebody or an option with this value. */
export function addsOne(value: unknown): boolean {
  if (typeof value === "string") return newName(value) !== undefined;
  if (typeof value !== "object" || !value) return false;
  return "new" in value || Object.values(value).some(addsOne);
}
/** The kinds of those records that are added with a new option. */
export const kindsWithNew = (
  all: Adding[],
  fields: { get: (kind: string) => Field[] | undefined },
) => [
  ...new Set(
    all.flatMap(({ kind, add }) =>
      fields.get(kind)?.some((is) => is.type === "choice" && addsOne(add[is.field])) ? kind : [],
    ),
  ),
];
/** An edit as the server takes it. The field that names the main link has a text for a new one too. */
export const asSent = (edit: EditField) => ({
  ...edit,
  want: typeof edit.want === "string" ? chosen(edit.want) : edit.want,
});

/** Somebody or an option that a value names: by the ID, or by the name of a new one. */
type Link = { id?: string; new?: string; place?: number };
const linkOf = (value: unknown): Link =>
  typeof value === "string" ? { id: value } : ((value ?? {}) as Link);

/** Which ID a save gave to the new one of these edits. */
export function knownFrom(edits: EditField[], replaced: ReplacedField[]) {
  const known: Known = new Map();
  for (const field of new Set(edits.map((edit) => edit.field))) {
    const wanted = edits.filter((edit) => edit.field === field).map(({ want }) => linkOf(want));
    const names = wanted.flatMap((want) => want.new ?? []);
    const all = replaced.filter((one) => one.field === field);
    const linksIn = (values: unknown[]) => values.flat().map(linkOf);
    const before = linksIn(all.map((one) => one.before));
    const after = linksIn(all.map((one) => one.after));
    // They stand in the order in which they were sent, among those whose ID was known before.
    const ids = after
      .toSorted((one, other) => (one.place ?? 0) - (other.place ?? 0))
      .flatMap(({ id }) => id ?? [])
      .filter((id) => ![...wanted, ...before].some((one) => one.id === id));
    // One of them was there already, and nobody can say which one. A read tells, as it does of
    // several options, which come in an order of their own.
    const areLinks = !all.some(({ after }) =>
      [after].flat().some((one) => typeof one === "string"),
    );
    const isClear = names.length === 1 || areLinks;
    if (names.length === ids.length && isClear)
      names.forEach((name, at) => known.set(newText(name), ids[at]!));
    // What a link says about somebody can be new as well.
    for (const want of wanted) {
      const now = want.id && after.find(({ id }) => id === want.id);
      if (!now) continue;
      for (const [part, said] of Object.entries(want)) {
        const { new: name } = typeof said === "object" ? linkOf(said) : {};
        const id = (now as Record<string, unknown>)[part];
        if (name !== undefined && typeof id === "string") known.set(newText(name), id);
      }
    }
  }
  return known;
}

/** The same value with the IDs of those that are not new any more. */
export function settled<T>(value: T, known: Known): T {
  if (typeof value === "string") {
    // A cell with several has a line for each.
    const lines = value.split("\n").map((line) => {
      const [text, id] = [...known].find(([text]) => line.endsWith(text)) ?? [];
      return text ? `${line.slice(0, -text.length)}${id!}` : line;
    });
    return lines.join("\n") as T;
  }
  if (Array.isArray(value)) return value.map((one) => settled(one as unknown, known)) as T;
  if (typeof value !== "object" || !value) return value;
  const { new: name, ...others } = value as { new?: unknown };
  const id = typeof name === "string" ? known.get(newText(name)) : undefined;
  if (id) return { id, ...others } as T;
  return Object.fromEntries(
    Object.entries(value).map(([key, one]) => [key, settled(one as unknown, known)]),
  ) as T;
}
