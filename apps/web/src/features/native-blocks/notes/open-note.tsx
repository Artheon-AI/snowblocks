import { Trash2 } from "lucide-react";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useSyncExternalStore,
  type ReactNode,
} from "react";

import { RestoreButton } from "@/features/records/erase";
import { Fixed, useSource } from "@/features/records/source";
import { daysLeft } from "@/lib/dates";
import { useClock } from "@/lib/today";
import { useOf } from "@/sync/records/use-records";
import { LeftNote } from "./not-saved";
import { Note } from "./note";
import { useStillTyping, useWriting } from "@/features/records/still-typing";

/** The note that the address names, whatever became of it. */
export function OpenNote({ id, on, gone }: { id: string; on: string; gone: () => void }) {
  const { records } = useSource();
  const { writing } = records;
  const watch = useCallback((changed: () => void) => writing.watch(id, changed), [writing, id]);
  const { isUnborn, isGone } = useSyncExternalStore(watch, () => writing.state(id));
  const isLeft = useSyncExternalStore(writing.watchLeft, () =>
    writing.leftOn().split(" ").includes(id),
  );
  // A link can have the ID of something else.
  const isNone = useOf(records, id, () => records.isGone("note", id));
  const { follow, wasWriting } = useWriting();
  const trashedAt = useOf(records, id, () => records.get(id)?.trashed_at ?? undefined);
  if ((isNone && !isUnborn) || isGone)
    return (
      <Ended wasWriting={wasWriting}>
        <p role="status" className="text-text-2">
          This note is not here any more, or it never was.
        </p>
        {isLeft && <LeftNote id={id} />}
      </Ended>
    );
  if (trashedAt)
    return (
      <Ended key="trash" wasWriting={wasWriting}>
        <InTrash {...{ id, trashedAt }} />
        {isLeft && <LeftNote id={id} />}
        <Fixed when>
          <Note {...{ id, on, gone }} isLarge />
        </Fixed>
      </Ended>
    );
  return (
    <div {...follow}>
      <Note {...{ id, on, gone }} isLarge />
    </div>
  );
}

/** Nobody can write in it any more. */
function Ended({ wasWriting, children }: { wasWriting: () => boolean; children: ReactNode }) {
  const { box, hold, letters } = useStillTyping<HTMLDivElement>();
  const goOn = useEffectEvent(() => {
    if (wasWriting()) hold();
  });
  useEffect(() => goOn(), []);
  return (
    <div
      ref={box}
      tabIndex={-1}
      {...letters}
      className="flex flex-col gap-(--space-4) outline-none"
    >
      {children}
    </div>
  );
}

/** Over a deleted note: how long it stays, and the way back. */
function InTrash({ id, trashedAt }: { id: string; trashedAt: string }) {
  const { canEdit } = useSource();
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
      <Trash2 aria-hidden className="size-4 shrink-0 text-icon" />
      <p role="status" className="min-w-0 flex-1 text-pretty">
        This note is in the trash.{" "}
        <span className="text-text-2">{useClock(() => daysLeft(trashedAt))}</span>
      </p>
      {canEdit && <RestoreButton kind="note" id={id} />}
    </div>
  );
}
