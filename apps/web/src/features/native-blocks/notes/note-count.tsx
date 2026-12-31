import { counted, useNotesOf } from "./notes-of";

/** How many notes are about a record. Nothing while nobody knows, and for none. */
export function NoteCount({ id }: { id: string }) {
  const { count } = useNotesOf(id);
  if (!count) return null;
  return <span className="text-xs font-normal text-text-3 tabular-nums">{counted(count)}</span>;
}
