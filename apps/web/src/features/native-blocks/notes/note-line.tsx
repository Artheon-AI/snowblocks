import { ChevronRight } from "lucide-react";
import { useLayoutEffect, useRef, useState, type RefObject } from "react";

import { calledAmong } from "@/components/person";
import { useSource } from "@/features/records/source";
import { Face, whoIs } from "@/features/records/who";
import { continueHere } from "@/lib/focus";
import { whenIn } from "@/lib/moments";
import { useClock } from "@/lib/today";
import { Note } from "./note";
import { writerOf } from "./note-head";
import { useWords } from "./use-words";

/** A note in the list of a record: one line, which opens into the whole of it. */
export function NoteLine({
  id,
  on,
  isOpen: startsOpen,
  gone,
}: {
  id: string;
  on: string;
  isOpen: boolean;
  gone: () => void;
}) {
  const [isOpen, setOpen] = useState(startsOpen);
  const arrow = useRef<HTMLButtonElement>(null);
  const isTurned = useRef(false);
  // The arrow of the line and the one of the whole note are two buttons, and whoever turned it
  // goes on with the other one.
  useLayoutEffect(() => {
    if (isTurned.current) continueHere(arrow.current);
  }, [isOpen]);
  const turn = (open: boolean) => {
    isTurned.current = true;
    setOpen(open);
  };
  if (!isOpen) return <Closed {...{ id, arrow }} open={() => turn(true)} />;
  return (
    <div className="flex min-w-0 gap-1.5 py-(--space-3)">
      <button
        ref={arrow}
        type="button"
        aria-label="Close the note"
        aria-expanded
        onClick={() => turn(false)}
        className="relative mt-px grid size-5 shrink-0 cursor-pointer place-items-center rounded-md text-icon hover:bg-(--wash-on) max-sm:before:absolute max-sm:before:-inset-2.5"
      >
        <ChevronRight aria-hidden className="size-3.5 rotate-90" />
      </button>
      <div className="min-w-0 flex-1">
        <Note {...{ id, on, gone }} />
      </div>
    </div>
  );
}

function Closed({
  id,
  arrow,
  open,
}: {
  id: string;
  arrow: RefObject<HTMLButtonElement | null>;
  open: () => void;
}) {
  const source = useSource();
  const { zone, people } = source;
  const { note, isRead, title, gist, isUnsaved } = useWords(id);
  const at = note?.created_at;
  const when = useClock(() => (at ? whenIn(at, zone) : ""));
  if (!isRead)
    return (
      <p role="status" className="py-(--space-2-5) text-text-3">
        Loading…
      </p>
    );
  const writer = writerOf(source, note);
  const who = writer.agent
    ? whoIs(people, writer)
    : writer.person
      ? calledAmong(people, writer.person, true)
      : whoIs(people, writer);
  return (
    <button
      ref={arrow}
      type="button"
      aria-expanded={false}
      onClick={open}
      className="-mx-2 flex w-[calc(100%+1rem)] min-w-0 cursor-pointer items-start gap-1.5 rounded-md px-2 py-(--space-2-5) text-left -outline-offset-2 hover:bg-(--wash-hover)"
    >
      <span className="grid size-5 shrink-0 place-items-center text-icon">
        <ChevronRight aria-hidden className="size-3.5" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="flex items-baseline gap-2">
          <span className="min-w-0 flex-1 truncate font-medium">{title}</span>
          <span className="shrink-0 text-xs text-text-3 tabular-nums">
            {isUnsaved ? "Not saved yet" : when}
          </span>
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-text-2">
          <Face entry={writer} />
          <span className="truncate">
            {who}: {gist}
          </span>
        </span>
      </span>
    </button>
  );
}
