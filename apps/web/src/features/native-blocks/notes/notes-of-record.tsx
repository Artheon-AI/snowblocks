import { Plus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { goOnHere } from "@/lib/focus";
import { useOf, useShown } from "@/sync/records/use-records";
import { startNote } from "./fresh";
import { LeftNote } from "./not-saved";
import { NoteLine } from "./note-line";
import { counted, useNotesOf } from "./notes-of";
import { useStillTyping, useWriting } from "@/features/records/still-typing";

/** So many lines come at once, and the next ones before somebody has scrolled there. */
const MANY = 30;

/** The notes of a record, the newest first. That one is open, and the others are a line each. */
export function NotesOfRecord({ id }: { id: string }) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const { list, ids, own, count, failed } = useNotesOf(id);
  const kind = useOf(records, id, () => records.get(id)?.kind);
  const left = useSyncExternalStore(writing.watchLeft, () => writing.leftOn(id));
  const { box: head, hold, letters } = useStillTyping<HTMLDivElement>();
  const { follow, wasWriting } = useWriting();
  // One that was begun keeps its place in the list, and so its editor, once the list has it.
  const all = [...own, ...ids];
  const isKnown = count !== undefined;
  /** The one that was the newest when they came. Whatever comes or goes later opens no other one. */
  const [first, setFirst] = useState<string>();
  if (first === undefined && (all.length || isKnown)) setFirst(all[0] ?? "");
  const [many, setMany] = useState(MANY);
  const shown = all.slice(0, many);
  useShown(
    records,
    shown.filter((one) => !own.includes(one)),
  );
  useEffect(() => writing.visit(id), [writing, id]);
  useEffect(() => void list.reach(many), [list, many]);
  const goOn = useEffectEvent(() => {
    if (document.activeElement === document.body && wasWriting()) hold();
  });
  // The editor that had the keyboard may have gone with its note.
  const places = shown.join(" ");
  useLayoutEffect(() => goOn(), [places]);
  const says = () => {
    if (!isKnown) return "Loading notes…";
    if (!count) return "No notes yet";
    return `${counted(count)} ${count === 1 ? "note" : "notes"}`;
  };
  return (
    <div className="@container flex flex-col">
      <div
        ref={head}
        tabIndex={-1}
        {...letters}
        className="flex min-h-[calc(var(--ctl-sm)+var(--space-2))] items-center justify-between gap-2 pb-(--space-2) outline-none"
      >
        {failed && !isKnown ? (
          <p role="alert">Could not load the notes</p>
        ) : (
          <p role="status" className="text-text-2 tabular-nums">
            {says()}
          </p>
        )}
        <div className="flex gap-2">
          {failed && !isKnown && (
            <Button variant="outline" size="sm" className="max-sm:h-11" onClick={list.retry}>
              Retry
            </Button>
          )}
          {canEdit && kind && (
            <Button
              variant="outline"
              size="sm"
              className="max-sm:h-11"
              onClick={() => startNote(records, { kind, id })}
            >
              <Plus aria-hidden /> New note
            </Button>
          )}
        </div>
      </div>
      {left && left.split(" ").map((one) => <LeftNote key={one} id={one} />)}
      {shown.length > 0 && (
        <ul {...follow} aria-label="Notes" className="divide-y divide-hair border-t border-hair">
          {shown.map((one) => (
            <li key={one}>
              <NoteLine
                id={one}
                on={id}
                isOpen={one === first || own.includes(one)}
                gone={() => goOnAt(head.current)}
              />
            </li>
          ))}
        </ul>
      )}
      {shown.length < all.length && (
        <More key={many} reached={() => setMany((now) => now + MANY)} />
      )}
    </div>
  );
}
/** The note that had the keyboard goes away, and with it the button that was pressed. */
const goOnAt = (head: HTMLElement | null) => setTimeout(() => goOnHere(head));

/** Below the last line. The next ones come shortly before somebody sees it. */
function More({ reached }: { reached: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const latest = useRef(reached);
  useEffect(() => {
    const element = end.current!;
    const watch = new IntersectionObserver(([entry]) => entry?.isIntersecting && latest.current(), {
      root: element.closest(".page-scroll"),
      rootMargin: "600px",
    });
    watch.observe(element);
    return () => watch.disconnect();
  }, []);
  return <div ref={end} aria-hidden className="h-px" />;
}
