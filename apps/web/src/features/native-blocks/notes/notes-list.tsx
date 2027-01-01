import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
  type RefObject,
} from "react";

import { Button } from "@/components/ui/button";
import { Faded } from "@/features/records/about";
import { NameOf } from "@/features/records/record-link";
import { RecordMark } from "@/features/records/record-mark";
import { useShownLines, useSource } from "@/features/records/source";
import { useHold } from "@/features/records/table/use-rows-held";
import { useLines, spaceOf } from "@/features/records/use-lines";
import { useNear } from "@/features/records/use-near";
import { Face, whoIs } from "@/features/records/who";
import { periodIn, timeIn, wholeMoment } from "@/lib/moments";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { FieldType, Named } from "@/sync/records/types";
import { useOf, useSeen, useShown } from "@/sync/records/use-records";
import type { AllNotes } from "./all-notes";
import { rowOf } from "./gist";
import type { Kept } from "./kept";
import { useInOrder, writerOf, type NoteRecord } from "./note-head";
import { useNames } from "./use-names";

/** So many more are read before somebody gets there. */
const AHEAD = 20;
const ROW = "[data-spot]";

/** The rows under the heading of their time. Only those in sight are drawn. */
export function NotesList({
  notes: { list, rows, own, count, failed, lines },
  open,
  search,
  box,
  kept,
  show,
  children,
}: {
  notes: AllNotes;
  open: string | undefined;
  /** What the rows were found by. */
  search: string;
  box: RefObject<HTMLDivElement | null>;
  kept: Kept;
  show: (id: string) => void;
  /** Stands above them. */
  children: ReactNode;
}) {
  const { records } = useSource();
  const inside = useRef<HTMLUListElement>(null);
  /** The row that has the keyboard. */
  const [held, setHeld] = useState<string>();
  const { heights } = kept;
  const { parts, from, to } = useLines(inside, heights, {
    ids: rows,
    count: Math.max(rows.length, count ?? 0),
    kept: held,
  });
  useHold(list, useNear(box, ROW));
  // The server knows nothing of those that this person just began.
  const near = rows
    .slice(Math.max(0, from - AHEAD), to + AHEAD)
    .filter((id) => !own.includes(id))
    .join(" ");
  useEffect(() => {
    void list.describe(near.split(" ").filter(Boolean));
    void list.reach(to);
    // After each answer it is asked again what its rows say.
  }, [list, near, to, lines]);
  useShown(
    records,
    near.split(" ").filter((id) => id && (records.get(id) || list.isAnswered(id))),
  );
  useLayoutEffect(() => {
    box.current!.scrollTo({ top: kept.top() });
  }, [box, kept]);
  const latest = useRef(show);
  useLayoutEffect(() => void (latest.current = show));
  const press = useCallback((id: string) => latest.current(id), []);
  return (
    <div
      ref={box}
      data-scrolls=""
      onScroll={({ currentTarget }) => kept.scroll(currentTarget.scrollTop)}
      onFocus={({ target }) =>
        setHeld(target.closest<HTMLElement>(ROW)?.dataset["spot"] ?? undefined)
      }
      onBlur={() => setHeld(undefined)}
      className="relative min-h-0 flex-1 overflow-y-auto p-(--space-2)"
    >
      <div>
        {children}
        {count === undefined && (failed ? <Failed retry={list.retry} /> : <Loading />)}
        <ul ref={inside} aria-label="Notes">
          {parts.map((part) =>
            "id" in part ? (
              <Row
                key={part.id}
                id={part.id}
                {...{ heights, search, press }}
                before={rows[rows.indexOf(part.id) - 1]}
                line={lines?.[part.id]}
                isOpen={part.id === open}
              />
            ) : (
              <li key={`after ${part.after}`} aria-hidden style={spaceOf(part.space)} />
            ),
          )}
        </ul>
      </div>
    </div>
  );
}

/** When it was written. One that nobody has yet is from now. */
function usePeriod(id: string | undefined, zone: string) {
  const { records } = useSource();
  const today = useToday(zone);
  const at = useOf(records, id ?? "", () => {
    const note = id === undefined ? undefined : (records.get(id) as NoteRecord | undefined);
    return note?.created_at;
  });
  const isNew = useOf(records, id ?? "", () => !!id && !records.get(id)) && !at;
  const isBegun = !!id && isNew && records.writing.text(id, "text") !== undefined;
  return { at, period: at ? periodIn(at, zone, today) : isBegun ? "Today" : undefined, today };
}

/** One note: its title, its first words, who wrote it and whom it is about. */
const Row = memo(function Row({
  id,
  before,
  line,
  search,
  isOpen,
  heights,
  press,
}: {
  id: string;
  /** The one above it. A heading stands between them once that is of another time. */
  before: string | undefined;
  /** What the server says of its text, where that is not its first words. */
  line: string | undefined;
  search: string;
  isOpen: boolean;
  heights: Kept["heights"];
  press: (id: string) => void;
}) {
  const source = useSource();
  const { records, zone, people } = source;
  const { writing } = records;
  const row = useRef<HTMLLIElement>(null);
  useEffect(() => heights.observe(row.current!), [heights]);
  const note = useSeen(records, id) as NoteRecord | undefined;
  const nameOf = useNames(id);
  const { at, period, today } = usePeriod(id, zone);
  const { period: above } = usePeriod(before, zone);
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  // What this person writes in it, letter by letter.
  const title = useSyncExternalStore(watch, () => writing.text(id, "title"));
  const text = useSyncExternalStore(watch, () => writing.text(id, "text"));
  const isUnsaved = useSyncExternalStore(watch, () => writing.state(id).isUnsaved);
  const isThere = !!note || text !== undefined;
  const says =
    text === undefined ? (line ?? note?.excerpt ?? note?.text) : rowOf(text, nameOf, search);
  const writer = writerOf(source, note);
  return (
    <li ref={row} data-id={id} {...(note && { "data-read": "" })}>
      {period !== undefined &&
        (before === undefined || (above !== undefined && above !== period)) && (
          <h2 className="px-2 pt-(--space-3) pb-1 text-xs font-medium text-text-3">{period}</h2>
        )}
      <button
        type="button"
        data-spot={id}
        aria-current={isOpen ? "true" : undefined}
        onClick={() => press(id)}
        className={cn(
          "flex w-full cursor-pointer flex-col gap-0.5 rounded-lg px-2 py-(--space-2) text-left -outline-offset-2 hover:bg-(--wash-hover)",
          isOpen && "bg-(--wash-on) hover:bg-(--wash-on)",
        )}
      >
        {isThere ? (
          <>
            <span className="flex w-full items-center gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">
                {(title ?? note?.title)?.trim() || "Untitled"}
              </span>
              <span
                title={at && wholeMoment(at, zone)}
                className="shrink-0 text-xs text-text-3 tabular-nums"
              >
                {isUnsaved ? "Not saved yet" : at ? timeIn(at, zone, today) : "Now"}
              </span>
            </span>
            <span className="line-clamp-2 w-full wrap-anywhere text-text-2">{says || "Empty"}</span>
            <span className="mt-0.5 flex w-full min-w-0 items-center gap-1.5 text-text-3">
              <span title={whoIs(people, writer)} className="flex">
                <Face entry={writer} />
                <span className="sr-only">{whoIs(people, writer)}</span>
              </span>
              <AboutRow id={id} />
            </span>
          </>
        ) : (
          <span role="status" className="flex h-16 items-start text-text-3">
            <span className="sr-only">Loading…</span>
            <span aria-hidden className="skeleton mt-1 h-3 w-40 rounded-xs" />
          </span>
        )}
      </button>
    </li>
  );
});

const toAny: FieldType = { type: "link", kind: "record" };
const nobody: Named[] = [];
/** The first record that a note is about, and how many more there are. */
function AboutRow({ id }: { id: string }) {
  const { records } = useSource();
  const { writing } = records;
  const inOrder = useInOrder();
  const note = useSeen(records, id) as NoteRecord | undefined;
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  const begun = useSyncExternalStore(watch, () => writing.beside(id))?.about as Named[] | undefined;
  const about = begun ?? note?.about ?? nobody;
  const those = useShownLines(toAny, about.map((one) => one.id).join("\n"), true);
  const [first, ...more] = inOrder(those);
  const kind = about.find((one) => one.id === first)?.kind;
  const name = useOf(records, first ?? "", () => records.called(first ?? ""));
  if (first === undefined || !kind) return null;
  return (
    <>
      <Faded id={first}>
        <span className="flex min-w-0 items-center gap-1.5">
          <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />
          <NameOf id={first} className="truncate" />
        </span>
      </Faded>
      {more.length > 0 && <span className="shrink-0">+{more.length}</span>}
    </>
  );
}

const Failed = ({ retry }: { retry: () => void }) => (
  <div className="flex flex-col items-start gap-(--space-2) px-2 py-(--space-4)">
    <p role="alert">Could not load the notes</p>
    <Button variant="outline" size="sm" className="max-sm:h-11" onClick={retry}>
      Retry
    </Button>
  </div>
);
/** Grey bars, but only for an answer that takes a while. */
const Loading = () => (
  <div role="status" className="animate-in duration-0 fade-in fill-mode-backwards delay-150">
    <span className="sr-only">Loading notes…</span>
    {Array.from({ length: 6 }, (_, at) => (
      <div key={at} aria-hidden className="flex flex-col gap-2 px-2 py-(--space-3)">
        <span className="skeleton h-3 w-40 rounded-xs" />
        <span className="skeleton h-3 w-full rounded-xs" />
        <span className="skeleton h-3 w-24 rounded-xs" />
      </div>
    ))}
  </div>
);
