import { Trash2 } from "lucide-react";
import { useCallback, useSyncExternalStore, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { About } from "@/features/records/about";
import { needsYou, Notice } from "@/features/records/notice";
import { personIn, useSource, type Source } from "@/features/records/source";
import { useKindOrder } from "@/features/records/record-mark";
import { Face, whoIs } from "@/features/records/who";
import { agoIn, wholeMoment } from "@/lib/moments";
import { useClock } from "@/lib/today";
import { cn } from "@/lib/utils";
import { cellOf, linesOf } from "@/sync/records/columns";
import type { By, FieldType, Named, RecordData } from "@/sync/records/types";
import { useCell, useColumn, useFields, useSeen } from "@/sync/records/use-records";

export type NoteRecord = RecordData & {
  title?: string | null;
  text?: string | null;
  created_at?: string;
  added_by?: string | null;
  added_with?: string | null;
  about?: Named[];
};
/** Who wrote a note. One that nobody has yet is from whoever looks. */
export function writerOf(source: Source, note: NoteRecord | undefined): By {
  const { added_by: by = source.me, added_with: agent } = note ?? {};
  return {
    person: (by && personIn(source, by)?.person) || undefined,
    ...(agent && { agent }),
  } as By;
}

/** The title with what is at its end. The bin is there for whoever may change the note. */
export const TitleLine = ({
  drop,
  isLarge = false,
  children,
}: {
  drop?: () => void;
  /** Nothing else is there, so the bin never hides. */
  isLarge?: boolean;
  children: ReactNode;
}) => (
  <div className="flex items-start gap-2">
    {children}
    {drop && (
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Delete the note"
        title="Delete"
        className={cn(
          "shrink-0",
          !isLarge &&
            "opacity-0 group-focus-within/note:opacity-100 group-hover/note:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
        )}
        onClick={drop}
      >
        <Trash2 aria-hidden />
      </Button>
    )}
  </div>
);

/** Who wrote it and when, and what it is about. */
export function NoteMeta({ id, on }: { id: string; on: string }) {
  const source = useSource();
  const { records, zone } = source;
  const note = useSeen(records, id) as NoteRecord | undefined;
  const at = note?.created_at;
  const ago = useClock(() => (at ? agoIn(at, zone) : "today"));
  // One that nobody has yet is from now.
  const whole = useClock(() => wholeMoment(at ?? new Date().toISOString(), zone));
  const writer = writerOf(source, note);
  return (
    <div className="flex min-h-6 flex-wrap items-center gap-x-3 gap-y-1 text-text-2">
      <span className="flex min-w-0 items-center gap-1.5" title={whole}>
        <Face entry={writer} />
        <span className="min-w-0 truncate">
          {whoIs(source.people, writer)}, {ago}
        </span>
      </span>
      <AboutNote {...{ id, on }} />
    </div>
  );
}

const nobody: Named[] = [];
/** The record on whose page they are comes first, and the others stand as everywhere. */
export function useInOrder(on?: string) {
  const { records } = useSource();
  const placeOf = useKindOrder();
  return (ids: string[]) =>
    ids.toSorted((one, other) => {
      if (one === on || other === on) return one === on ? -1 : 1;
      const [a, b] = [one, other].map((id) => ({
        place: placeOf(records.get(id)?.kind ?? ""),
        name: records.called(id) ?? "",
      })) as [{ place: number; name: string }, { place: number; name: string }];
      return a.place - b.place || a.name.localeCompare(b.name, "en");
    });
}
function AboutNote({ id, on }: { id: string; on: string }) {
  const { records, canEdit } = useSource();
  const { writing } = records;
  const { fields } = useFields(records, "note");
  const inOrder = useInOrder(on);
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  // The server knows nothing of a new one, which says itself whom it is about.
  const begun = useSyncExternalStore(watch, () => writing.beside(id))?.about as Named[] | undefined;
  const about = fields?.find(({ field }) => field === "about");
  const is = about?.type === "link" ? about : undefined;
  if (!begun)
    return is ? (
      <AboutSaved {...{ id, is, inOrder }} most={is.most ?? 1} />
    ) : (
      <Known {...{ id, inOrder }} />
    );
  const say = (next: Named[]) => writing.say(id, { about: next });
  return (
    <About
      hasTrashed
      ids={inOrder(begun.map((one) => one.id))}
      {...{ is }}
      most={is?.most ?? 1}
      {...(canEdit && {
        add: (one) => say([...begun, one]),
        remove: (gone) => say(begun.filter((one) => one.id !== gone)),
      })}
    />
  );
}
type Order = { inOrder: (ids: string[]) => string[] };
/** Until somebody knows the fields of a note, nobody can change them. */
function Known({ id, inOrder }: Order & { id: string }) {
  const { records } = useSource();
  const { about = nobody } = (useSeen(records, id) ?? {}) as NoteRecord;
  return <About hasTrashed ids={inOrder(about.map((one) => one.id))} is={undefined} most={0} />;
}
function AboutSaved({
  id,
  is,
  most,
  inOrder,
}: Order & { id: string; is: Extract<FieldType, { type: "link" }>; most: number }) {
  const { records, canEdit } = useSource();
  const at = { kind: "note", id, column: cellOf.all("about") };
  const cell = useCell(records, at);
  const column = useColumn(records, at);
  const ids = linesOf(cell.text);
  const set = (next: string[]) => records.set(at, next.join("\n"));
  return (
    <>
      <About
        hasTrashed
        ids={inOrder(ids)}
        {...{ is, most }}
        {...(canEdit && {
          add: (one) => set([...ids, one.id]),
          remove: (gone) => set(ids.filter((one) => one !== gone)),
        })}
      />
      {canEdit && column && needsYou(cell) && (
        <div
          className={cn("basis-full rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)")}
        >
          <Notice {...{ at, cell, column }} done={() => {}} />
        </div>
      )}
    </>
  );
}
