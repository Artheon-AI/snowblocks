import { useState, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { counted } from "@/features/native-blocks/crm/board/words";
import { ErasedNote, Note } from "@/features/native-blocks/notes/note";
import { useSource } from "@/features/records/source";
import { useList } from "@/sync/records/use-records";

/** Each has an editor, and nobody writes in more than a few. */
const MANY = 20;

function useNotesOf(id: string) {
  const { records } = useSource();
  const where = [{ field: "about", is: "is" as const, value: id }];
  const sort = [{ field: "created_at", descending: true }];
  return useList(records, { kind: "note", where, sort }, true);
}
/** How many notes are about a record. Nothing while nobody knows, and for none. */
export function NoteCount({ id }: { id: string }) {
  const { count } = useNotesOf(id);
  if (!count) return null;
  return <span className="text-xs font-normal text-text-3 tabular-nums">{counted(count)}</span>;
}

/** The notes about a record, the newest first, each to read and to write in. */
export function NotesOfRecord({ id }: { id: string }) {
  const { writing } = useSource().records;
  const { list, ids, count, failed } = useNotesOf(id);
  const gone = useSyncExternalStore(writing.watchGone, () => writing.goneOn(id));
  const [shown, show] = useState(MANY);
  const isKnown = count !== undefined;
  const says = () => {
    if (!isKnown) return "Loading notes…";
    if (!count) return "No notes yet";
    return `${counted(count)} ${count === 1 ? "note" : "notes"}`;
  };
  return (
    <div className="@container flex flex-col">
      <div className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2)">
        {failed && !isKnown ? (
          <>
            <p role="alert">Could not load the notes</p>
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={list.retry}>
              Retry
            </Button>
          </>
        ) : (
          <p role="status" className="text-text-2 tabular-nums">
            {says()}
          </p>
        )}
      </div>
      {gone && gone.split(" ").map((one) => <ErasedNote key={one} id={one} />)}
      {ids.length > 0 && (
        <ul aria-label="Notes" className="divide-y divide-hair border-t border-hair">
          {ids.slice(0, shown).map((one) => (
            <li key={one} className="py-(--space-4)">
              <Note id={one} on={id} />
            </li>
          ))}
        </ul>
      )}
      {shown < ids.length && (
        <Button
          variant="outline"
          size="sm"
          className="self-start max-sm:h-11"
          onClick={() => show(shown + MANY)}
        >
          Show more
        </Button>
      )}
    </div>
  );
}
