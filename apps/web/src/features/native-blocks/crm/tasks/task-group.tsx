import { useEffect, useRef, type ReactNode } from "react";

import { useSource } from "@/features/records/source";
import { useShown } from "@/sync/records/use-records";
import { TaskLine, type OnRecord, type Picking } from "./task-line";
import { useLines, type LineHeights, spaceOf } from "@/features/records/use-lines";

/** So many more are read before somebody gets there. */
const AHEAD = 20;

export type Group = {
  name: string;
  ids: string[];
  /** How many there are. Some of them can have no ID yet. */
  count: number;
  /** Their list reads on when somebody looks at this many of the group. */
  reach: (seen: number) => void;
};

/** What every group has over its lines. */
export function GroupHead({ children, count }: { children: ReactNode; count: number }) {
  return (
    <h2 className="flex items-baseline gap-2 px-(--space-2) pt-(--space-5) pb-(--space-1-5) font-semibold">
      {children}
      <span className="text-xs font-normal text-text-3 tabular-nums">
        {count.toLocaleString("en")}
      </span>
    </h2>
  );
}

/** The lines of one group. Only those in sight are drawn. */
export function TaskLines({
  group: { name, ids, count, reach },
  heights,
  kept,
  picking,
  onRecord,
  className,
}: {
  group: Group;
  heights: LineHeights;
  kept: string | undefined;
  /** On the page of all tasks somebody can tick several of them. */
  picking?: ({ picked: ReadonlySet<string> } & Pick<Picking, "isPicking" | "pick">) | undefined;
  onRecord?: OnRecord;
  className?: string;
}) {
  const { records } = useSource();
  const list = useRef<HTMLUListElement>(null);
  const { parts, from, to } = useLines(list, heights, { ids, count, kept });
  useShown(records, ids.slice(Math.max(0, from - AHEAD), to + AHEAD));
  const read = useRef(reach);
  useEffect(() => void (read.current = reach));
  useEffect(() => read.current(to), [to, ids]);
  return (
    <ul ref={list} aria-label={name} className={className ?? "border-t border-hair"}>
      {parts.map((part) =>
        "id" in part ? (
          <Measured
            key={part.id}
            {...{ heights, onRecord }}
            id={part.id}
            picking={picking && { ...picking, isPicked: picking.picked.has(part.id) }}
          />
        ) : (
          <li key={`after ${part.after}`} aria-hidden style={spaceOf(part.space)} />
        ),
      )}
    </ul>
  );
}
function Measured({
  id,
  heights,
  picking,
  onRecord,
}: {
  id: string;
  heights: LineHeights;
  picking: Picking | undefined;
  onRecord: OnRecord | undefined;
}) {
  const line = useRef<HTMLLIElement>(null);
  useEffect(() => heights.observe(line.current!), [heights]);
  return (
    <TaskLine {...{ id, picking, line }} {...onRecord} className={picking && "px-(--space-2)"} />
  );
}
