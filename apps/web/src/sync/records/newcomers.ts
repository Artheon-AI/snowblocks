import type { EditField, Known, ReplacedField } from "./types";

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
/** The field that says which link is the main one has a text here also for a new one. */
const sent = (value: unknown) => {
  const name = typeof value === "string" ? newName(value) : undefined;
  return name === undefined ? value : { new: name };
};
/** An edit as the server takes it. */
export const asSent = (edit: EditField) => ({ ...edit, want: sent(edit.want) });

/** Which ID a save gave to the new one of these edits. */
export function knownFrom(edits: EditField[], replaced: ReplacedField[]) {
  type Link = { id?: string; new?: string; place?: number } | null;
  const known: Known = new Map();
  for (const field of new Set(edits.map((edit) => edit.field))) {
    const wanted = edits.filter((edit) => edit.field === field).map(({ want }) => want as Link);
    const names = wanted.flatMap((want) => want?.new ?? []);
    // They stand in the order in which they were sent, among those whose ID was known before.
    const ids = replaced
      .filter((one) => one.field === field)
      .map(({ after }) => after as Link)
      .toSorted((one, other) => (one?.place ?? 0) - (other?.place ?? 0))
      .flatMap((after) => after?.id ?? [])
      .filter((id) => !wanted.some((want) => want?.id === id));
    // One of them was there already, and nobody can say which one. A read tells.
    if (names.length === ids.length)
      names.forEach((name, at) => known.set(newText(name), ids[at]!));
  }
  return known;
}

/** The same value with the IDs of those that are not new any more. */
export function settled<T>(value: T, known: Known): T {
  if (typeof value === "string") {
    const [text, id] = [...known].find(([text]) => value.endsWith(text)) ?? [];
    return (text ? `${value.slice(0, -text.length)}${id!}` : value) as T;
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
