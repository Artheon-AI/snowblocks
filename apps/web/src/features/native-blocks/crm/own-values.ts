import { invalid } from "@/features/records/refused";
import { linesOf, textOf } from "@/sync/records/columns";
import { chosen } from "@/sync/records/newcomers";
import { isSeveral, ownType, readValue } from "@/sync/records/reading";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Field } from "@/sync/records/types";
import type { Draft } from "./making";

/** The same mark that the server puts before the key of every field that a team added. */
export const isOwn = (field: string) => field.startsWith("own.");

/** What a draft says in a field of the team, as the text of a cell. */
export const ownText = ({ own, also }: Draft, field: string) => own[field] ?? textOf(also[field]);

/** What is saved for it. Null if it is empty, and nothing if it cannot be read. */
function valueOf(is: Field, text: string) {
  if (!isSeveral(is)) return readValue(is, text);
  const all = linesOf(text).map(chosen);
  return all.length ? all : null;
}

/**
 * What a new record gets beside what its window has a line for. A field of the team that somebody
 * deleted meanwhile is left out, so that everything else can be added.
 */
export function besides(draft: Draft, fields: Field[] | undefined): Record<string, unknown> {
  const { also, own } = draft;
  const names = new Set([...Object.keys(also), ...Object.keys(own)]);
  return Object.fromEntries(
    [...names].flatMap((name): [string, unknown][] => {
      if (!isOwn(name) || !fields) return name in also ? [[name, also[name]]] : [];
      const is = fields.find(({ field }) => field === name);
      const value = is && valueOf(is, ownText(draft, name));
      return value == null ? [] : [[name, value]];
    }),
  );
}

/** The first field of the team in which nobody can read what was typed, and why. */
export function unread(
  draft: Draft,
  fields: Field[] | undefined,
): [field: string, why: string] | undefined {
  for (const is of fields ?? []) {
    const text = ownText(draft, is.field);
    if (ownType(is) && valueOf(is, text) === undefined) return [is.field, invalid(is, text)];
  }
  return undefined;
}

/** Whether a save was refused over a field of the team that somebody deleted a moment ago. */
export async function isGone(
  records: Pick<RecordsOfPage, "learnAnew">,
  kind: string,
  name: string | null | undefined,
) {
  if (!name || !isOwn(name)) return false;
  const fields = await records.learnAnew(kind);
  return !!fields && !fields.some(({ field }) => field === name);
}
