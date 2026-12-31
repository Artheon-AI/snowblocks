import { useEffect, useState } from "react";

import { NameOf } from "@/features/records/record-link";
import { personIn, useSource } from "@/features/records/source";
import { whoIs } from "@/features/records/who";
import { calledAmong } from "@/components/person";
import { dayLabel } from "@/lib/days";
import { useToday } from "@/lib/today";
import type { By } from "@/sync/records/types";
import { useSeen } from "@/sync/records/use-records";
import type { TaskData } from "./tasks-of";
import { standingOf, type Walk } from "./walk";

/** Who did that to the task. Nothing until there is an answer, which can be that nobody knows. */
function useWho(id: string, what: "deleted" | "due" | "owner" | undefined, version: number) {
  const { records } = useSource();
  const [found, setFound] = useState<{ key: string; by: By | undefined }>();
  const key = `${id} ${what ?? ""} ${String(version)}`;
  useEffect(() => {
    if (!what) return;
    let isLate = false;
    const at = { kind: "task", id };
    void records
      .whoChanged(at, what === "deleted" ? what : [what])
      .then((by) => isLate || setFound({ key, by }));
    return () => void (isLate = true);
  }, [records, id, what, key]);
  return found?.key === key ? found : undefined;
}

const says = { done: undefined, deleted: "deleted", later: "due", given: "owner" } as const;

/**
 * What somebody else did to a task that this person wanted to go through: who, and what. It names
 * the task, unless it stands above it.
 */
export function Happened({ walk, id, isHere }: { walk: Walk; id: string; isHere?: boolean }) {
  const source = useSource();
  const { records, me, zone, people } = source;
  const task = useSeen(records, id) as TaskData | undefined;
  const today = useToday(zone);
  const standing = standingOf(walk, id, today);
  const what = standing === "open" || standing === "unsaved" ? undefined : says[standing];
  const found = useWho(id, what, task?.version ?? 0);
  if (standing === "open" || standing === "unsaved") return null;
  if (what && !found) return null;
  const by = found?.by;
  const finisher = task?.finished_by ? personIn(source, task.finished_by)?.person : undefined;
  const nobody = "Somebody";
  const who =
    standing === "done"
      ? task?.finished_by === me
        ? "You"
        : finisher
          ? calledAmong(people, finisher, true)
          : nobody
      : by
        ? whoIs(people, by)
        : nobody;
  const name = isHere ? "this task" : <NameOf id={id} missing="a task" />;
  if (standing === "done")
    return (
      <>
        {who} finished {name}
      </>
    );
  if (standing === "deleted")
    return (
      <>
        {who} deleted {name}
      </>
    );
  if (standing === "later")
    return (
      <>
        {who} moved {name} to {dayLabel(task!.due!, today)}
      </>
    );
  const owner = task?.owner ? personIn(source, task.owner)?.person : undefined;
  if (owner && by?.person?.username === owner.username)
    return (
      <>
        {who} took {name} over
      </>
    );
  return (
    <>
      {who} gave {name} to {owner ? calledAmong(people, owner, true) : "somebody else"}
    </>
  );
}

const MOST = 2;
/** Those that somebody else was first with, in a line each. More than fit are counted. */
export function PassedOver({ walk }: { walk: Walk }) {
  const { passed } = walk;
  if (!passed.length) return null;
  const left = passed.length - MOST;
  return (
    <div role="status" className="flex flex-col gap-0.5 text-text-2">
      {passed.slice(0, MOST).map((id) => (
        <p key={id} className="line-clamp-2 text-pretty wrap-anywhere">
          <Happened {...{ walk, id }} />
        </p>
      ))}
      {left > 0 && <p>And {left.toLocaleString("en")} more</p>}
    </div>
  );
}
