import type { Move } from "./moves";
import type { RecordData } from "./types";

/**
 * What a record says after a move: the option, what the kind says follows from it, and what they
 * said with it. One that is there already only takes the last.
 */
export function saidBy(
  { kind, column, to, also }: Omit<Move, "ids">,
  record: RecordData,
  brings: () => object | undefined,
) {
  const says = record as Record<string, unknown>;
  const at = { kind, id: record.id, column };
  const isThere = says[column] === to;
  if (isThere && !also) return { at, fields: [] };
  const all: Record<string, unknown> = { [column]: to, ...(!isThere && brings()), ...also };
  const fields = Object.entries(all).map(([field, want]) => ({ field, saw: says[field], want }));
  return { at, fields };
}
