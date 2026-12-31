import { ArrowLeft, NotebookPen, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useRef, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { useSource } from "@/features/records/source";
import { useKeys } from "@/features/records/use-keys";
import type { Navigation } from "@/features/tabs/use-navigation";
import { goOnHere } from "@/lib/focus";
import { useNarrow } from "@/lib/narrow";
import { noteIn, notePlace } from "@/lib/place";
import { cn } from "@/lib/utils";
import { useOf } from "@/sync/records/use-records";
import { NOTES, useAllNotes } from "./all-notes";
import { beginNote } from "./fresh";
import { isKeptBefore, keepAt, keptAt, type Kept } from "./kept";
import { LeftNote } from "./not-saved";
import { NotesHead } from "./notes-head";
import { NotesList } from "./notes-list";
import { OpenNote } from "./open-note";

export type NotesPageProps = {
  nav: Navigation;
  /** A record is open beside it, and the keys are for that one. */
  isBeside: boolean;
  /** What a reload keeps of the page. It says of an open note that nobody has written in it. */
  part: string | undefined;
  setPart: (part: string | undefined) => void;
};
const BEGUN = "begun";

/** Every note, found by its words, by who wrote it and by whom it is about, with one open. */
export function NotesPage(props: NotesPageProps) {
  const { records } = useSource();
  const kept = keptAt(records, props.nav.tab);
  return <Notes key={kept.key} {...props} kept={kept} />;
}

function Notes({ nav, isBeside, part, setPart, kept }: NotesPageProps & { kept: Kept }) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const isNarrow = useNarrow();
  const asked = useSyncExternalStore(kept.watch, kept.get);
  const box = useRef<HTMLDivElement>(null);
  const place = noteIn(nav.tab.place);
  // One without a letter is nowhere any more once they left it.
  const isNever = useOf(records, place ?? "", () => !!place && records.isMissing(place));
  const isUnborn = useSyncExternalStore(
    writing.watchLeft,
    () => !!place && writing.state(place).isUnborn,
  );
  const isNothing = part === BEGUN && isNever && !isUnborn;
  const open = isNothing ? undefined : place;
  const notes = useAllNotes(asked, open);
  const { rows, total, isSettled, isLonger } = notes;
  const left = useSyncExternalStore(writing.watchLeft, () => writing.leftOn());
  useEffect(() => writing.visit(NOTES), [writing]);

  /** Show it in place of the one that is open, so that one step back leaves all of them. */
  function show(id: string) {
    if (id === place) return;
    setPart(undefined);
    // From the list of a phone it is a page of its own.
    const isNext = !(isNarrow && !place) && isKeptBefore(records, nav.tab, kept);
    if (isNext) nav.pass(notePlace(id));
    else keepAt(records, nav.go(notePlace(id)).step, kept);
  }
  function toList() {
    if (nav.tab.back[0]?.place === "crm-notes") return nav.step("back");
    keepAt(records, nav.go("crm-notes").step, kept);
  }
  function ask(change: Parameters<Kept["ask"]>[0]) {
    kept.narrow(true);
    kept.scroll(0);
    box.current?.scrollTo({ top: 0 });
    kept.ask(change);
  }
  function begin() {
    const { about } = asked;
    const isThere = about && !records.get(about.id)?.trashed_at && !records.isMissing(about.id);
    kept.ask({ search: "", by: undefined });
    kept.narrow(false);
    kept.scroll(0);
    box.current?.scrollTo({ top: 0 });
    show(beginNote(records, NOTES, isThere ? [{ kind: about.kind, id: about.id }] : []));
    setPart(BEGUN);
  }
  useKeys({ n: canEdit ? begin : undefined }, isBeside);
  /** The open one goes to the trash. */
  function goOn(id: string) {
    const next = rows.find((one) => one !== id);
    if (isNarrow) return toList();
    nav.pass(next ? notePlace(next) : "crm-notes");
    setPart(undefined);
    if (!next) return;
    setTimeout(() => goOnHere(box.current?.querySelector(`[data-spot="${next}"]`) ?? null));
  }
  // Beside the list stands one of what is left in it. No change of somebody else opens another one.
  const follow = useEffectEvent(() => {
    if (isNarrow || !isSettled) return;
    const [first] = rows;
    if (open !== undefined) {
      if (!kept.hasNarrowed()) return;
      kept.narrow(false);
      if (isLonger || rows.includes(open)) return;
      nav.pass(first ? notePlace(first) : "crm-notes");
      setPart(undefined);
    } else if (first !== undefined) {
      kept.narrow(false);
      nav.pass(notePlace(first));
      setPart(undefined);
    }
  });
  useEffect(() => follow(), [isNarrow, isSettled, rows, open]);

  const others = left.split(" ").filter((id) => id && id !== open);
  const add = canEdit ? begin : undefined;
  if (total === 0 && !notes.own.length && !others.length && open === undefined)
    return <NoNotes add={add} />;
  const isList = !isNarrow || open === undefined;
  return (
    <div className="flex min-h-0 flex-1">
      {isList && (
        <section
          aria-label="All notes"
          className="flex w-88 shrink-0 flex-col border-r border-hair max-sm:w-full max-sm:border-r-0"
        >
          <NotesHead {...{ asked, ask, notes, add }} />
          <NotesList {...{ notes, open, box, kept, show }} search={notes.query.search ?? ""}>
            {others.map((id) => (
              <div key={id} className="px-2 pb-(--space-2)">
                <LeftNote id={id} />
              </div>
            ))}
            {notes.count === 0 && !rows.length && isSettled && (
              <div className="flex flex-col items-start gap-(--space-2) px-2 py-(--space-4) text-text-2">
                <p>{notes.isAll ? "No notes yet." : "No note matches."}</p>
                {!notes.isAll && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="max-sm:h-11"
                    onClick={() => ask({ search: "", by: undefined, about: undefined })}
                  >
                    Show all notes
                  </Button>
                )}
              </div>
            )}
          </NotesList>
        </section>
      )}
      {open !== undefined ? (
        <div
          data-keeps="note"
          className={cn(
            "relative min-w-0 flex-1 scroll-pt-14 overflow-y-auto px-(--space-8) max-sm:px-4",
            "py-(--space-6) max-sm:py-(--space-3)",
          )}
        >
          {isNarrow && (
            <Button variant="ghost" className="mb-2 -ml-3 max-sm:h-11" onClick={toList}>
              <ArrowLeft aria-hidden /> All notes
            </Button>
          )}
          <div className="mx-auto max-w-2xl">
            <OpenNote key={open} id={open} on={NOTES} gone={() => goOn(open)} />
          </div>
        </div>
      ) : (
        !isNarrow &&
        isSettled &&
        !rows.length && <p className="m-auto text-text-2">Choose a note to read it.</p>
      )}
    </div>
  );
}

/** Nobody wrote one yet: what belongs here, and the way to start. */
const NoNotes = ({ add }: { add: (() => void) | undefined }) => (
  <div className="flex flex-1 flex-col items-center justify-center gap-4 p-6 text-center text-balance">
    <div className="flex max-w-sm flex-col items-center gap-2">
      <span className="mb-2 grid size-8 place-items-center rounded-lg border border-hair-2 text-foreground [&_svg]:size-4">
        <NotebookPen aria-hidden />
      </span>
      <h2 className="text-sm font-semibold">No notes yet</h2>
      <p className="text-sm/relaxed text-text-2">
        Every note about a company, a contact or a deal is here.
      </p>
    </div>
    {add && (
      <Button className="max-sm:h-11" onClick={add}>
        <Plus aria-hidden /> New note
      </Button>
    )}
  </div>
);
