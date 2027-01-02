import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import { useActs, useOf, useSeen, useShown } from "@/sync/records/use-records";
import { DayOf } from "./task-day";
import type { TaskData } from "./tasks-of";
import { createLineHeights, useLines, spaceOf } from "@/features/records/use-lines";
import { besideOf, dueOf, standingOf, type Walk } from "./walk";

/** Every task that they go through, with what became of it. A press goes to it. */
export function WalkList({ walk, go }: { walk: Walk; go: (at: number) => void }) {
  const { records } = useSource();
  const { ids, at } = walk;
  const kept = ids[at];
  const list = useRef<HTMLOListElement>(null);
  const [heights] = useState(createLineHeights);
  const { parts, from, to } = useLines(list, heights, { ids, count: ids.length, kept });
  useShown(records, ids.slice(from, to));
  useEffect(() => {
    list.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest" });
  }, [kept]);
  return (
    <div
      data-keeps="walk"
      className="min-h-0 flex-1 overflow-y-auto border-t border-hair p-(--space-2)"
    >
      <ol ref={list} aria-label="Tasks to go through">
        {parts.map((part) =>
          "id" in part ? (
            <Row
              key={part.id}
              {...{ walk, heights }}
              id={part.id}
              isHere={part.id === kept}
              go={() => go(ids.indexOf(part.id))}
            />
          ) : (
            <li key={`after ${part.after}`} aria-hidden style={spaceOf(part.space)} />
          ),
        )}
      </ol>
    </div>
  );
}

function Row({
  walk,
  id,
  isHere,
  go,
  heights,
}: {
  walk: Walk;
  id: string;
  isHere: boolean;
  go: () => void;
  heights: ReturnType<typeof createLineHeights>;
}) {
  const { records, zone } = useSource();
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => heights.observe(line.current!), [heights]);
  const task = useSeen(records, id) as TaskData | undefined;
  useActs(records);
  const standing = standingOf(walk, id, useToday(zone));
  const beside = besideOf(walk, id);
  const isDone = standing === "done";
  const isOver = isDone || standing === "deleted";
  return (
    <li ref={line} data-id={id} {...(task && { "data-read": "" })}>
      <button
        type="button"
        aria-current={isHere ? "true" : undefined}
        onClick={go}
        className={cn(
          "flex min-h-(--item-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 py-1 text-left -outline-offset-2 hover:bg-(--wash-hover)",
          isHere && "bg-(--wash-on) hover:bg-(--wash-on)",
        )}
      >
        <span
          aria-hidden
          className={cn(
            "grid size-4 shrink-0 place-items-center rounded-full border",
            isDone
              ? "border-transparent bg-mark-green text-background"
              : "border-hair-3 text-transparent",
          )}
        >
          <Check className="size-2.5" strokeWidth={3} />
        </span>
        <span className="flex min-w-0 flex-1 flex-col">
          {task || standing === "deleted" ? (
            <span className={cn("truncate", isOver && "text-text-3 line-through")}>
              {task?.title ?? "An erased task"}
            </span>
          ) : (
            <span aria-label="Loading…" className="my-1 skeleton h-3 w-40 rounded-xs" />
          )}
          {beside && <About {...beside} />}
        </span>
        <span className="shrink-0">
          {isDone ? (
            <span className="text-text-3">Done</span>
          ) : standing === "deleted" ? (
            <span className="text-text-3">Deleted</span>
          ) : standing === "unsaved" ? (
            <span className="text-text-2">Not saved</span>
          ) : (
            task && <DayOf due={dueOf(walk, id)} finished={undefined} />
          )}
        </span>
      </button>
    </li>
  );
}
function About({ kind, id }: { kind: string; id: string }) {
  const { records } = useSource();
  const name = useOf(records, id, () => records.called(id));
  return (
    <span className="flex min-w-0 items-center gap-1.5 text-text-3">
      <RecordMark {...{ kind, name }} className="size-4 text-[9px]" />
      <span className="truncate">{name}</span>
    </span>
  );
}
