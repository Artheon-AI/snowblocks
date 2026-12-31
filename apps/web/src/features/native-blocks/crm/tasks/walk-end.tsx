import { Check, CircleAlert } from "lucide-react";
import { useCallback, useRef, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { useActs, useShown } from "@/sync/records/use-records";
import { TaskNotices } from "./task-notices";
import { pendingOf, standingOf, sumOf, type Walk } from "./walk";
import { PassedOver } from "./walk-happened";

/** Draws again when one of these says something else. */
function useWatched(walk: Walk) {
  const { records, ids } = walk;
  const times = useRef(0);
  const watch = useCallback(
    (changed: () => void) => {
      const tell = () => {
        times.current++;
        changed();
      };
      const stops = ids.map((id) => records.watch(id, tell));
      return () => stops.forEach((stop) => stop());
    },
    [records, ids],
  );
  useSyncExternalStore(watch, () => times.current);
}

/** A change of this task that nobody knows to be saved, with the reason and what to do about it. */
export function Unsaved({ id }: { id: string }) {
  const { records } = useSource();
  useActs(records);
  const isUnsure = pendingOf(records, id).some((act) => act.isUnsure);
  return (
    <>
      {isUnsure && (
        <div className="flex items-center gap-2">
          <p role="status" className="min-w-0 flex-1 text-pretty">
            Could not confirm that this was saved.
          </p>
          <Button
            variant="outline"
            size="sm"
            className="max-sm:h-11"
            onClick={() => records.askAgain()}
          >
            Try again
          </Button>
        </div>
      )}
      <TaskNotices id={id} />
    </>
  );
}

/** What became of all of them, once somebody went past the last one. */
export function WalkEnd({
  walk,
  close,
  back,
}: {
  walk: Walk;
  close: () => void;
  /** Goes to the one at this place. */
  back: (at: number) => void;
}) {
  const { records, zone } = useSource();
  const { ids } = walk;
  useShown(records, ids);
  useWatched(walk);
  useActs(records);
  const today = useToday(zone);
  const isRead = ids.every((id) => records.seen(id) || records.isMissing(id));
  const all = ids.map((id) => standingOf(walk, id, today));
  const open = all.indexOf("open");
  const unsaved = ids.filter((_, at) => all[at] === "unsaved");
  return (
    <div className="m-auto flex max-h-full max-w-sm flex-col items-center gap-(--space-4) overflow-y-auto p-(--space-6) text-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-(--wash-on)">
        {unsaved.length ? (
          <CircleAlert aria-hidden className="size-5 text-text-2" />
        ) : (
          <Check aria-hidden className="size-5 text-mark-green" />
        )}
      </span>
      <div className="flex flex-col gap-1">
        <h2 className="type-title text-lg">
          {unsaved.length ? "Not everything is saved" : "All done"}
        </h2>
        <p role="status" className="text-pretty text-text-2 tabular-nums">
          {isRead ? sumOf(all) : "Counting…"}
        </p>
      </div>
      <PassedOver walk={walk} />
      {unsaved.length > 0 && (
        <ul aria-label="Not saved" className="flex w-full flex-col gap-(--space-3) text-left">
          {unsaved.map((id) => (
            <li key={id}>
              <p className="font-medium wrap-anywhere">
                <NameOf id={id} missing="An erased task" />
              </p>
              <Unsaved id={id} />
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        {open >= 0 && (
          <Button variant="outline" className="max-sm:h-11" onClick={() => back(open)}>
            Back to open tasks
          </Button>
        )}
        <Button className="max-sm:h-11" onClick={close}>
          All tasks
        </Button>
      </div>
    </div>
  );
}
