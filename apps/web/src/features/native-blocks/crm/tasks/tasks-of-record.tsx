import {
  useCallback,
  useRef,
  useState,
  type FocusEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";

import { Button } from "@/components/ui/button";
import { useCrm } from "@/features/native-blocks/crm/around";
import { useOnPage } from "@/features/native-blocks/crm/on-page";
import { More, PartOfRecord } from "@/features/native-blocks/crm/part-of-record";
import { useSource } from "@/features/records/source";
import { useHold } from "@/features/records/table/use-rows-held";
import { hasPage } from "@/lib/kinds";
import type { RecordKind } from "@/lib/place";
import { useFields, useList, useOf, useSeen, useShown } from "@/sync/records/use-records";
import { AddTask } from "./add-task";
import { LostTasks } from "./lost-tasks";
import { useOwnerFor } from "./owner-for";
import { TaskLines } from "./task-group";
import { Coming, TaskLine } from "./task-line";
import { doneOn, FEW, fewOn, openOn, type TaskData } from "./tasks-of";
import { useLineFocus } from "./use-line-focus";
import { createLineHeights } from "@/features/records/use-lines";
import { useNear } from "@/features/records/use-near";
import { useQuestion, useUndoWhileEmpty } from "./use-question";

/** What the tasks of a record are called on its page, and the line that adds one. */
const words: Record<RecordKind, { title: string; add: string }> = {
  company: { title: "To do", add: "Add a task" },
  contact: { title: "To do", add: "Add a task" },
  deal: { title: "Next steps", add: "Add the next step" },
};
const counted = (count: number) => count.toLocaleString("en");

/** How many open tasks a record has. Nothing while nobody knows, and for none. */
export function TaskCount({ id }: { id: string }) {
  const { count } = useList(useSource().records, fewOn(id), true);
  if (!count) return null;
  return <span className="text-xs font-normal text-text-3 tabular-nums">{counted(count)}</span>;
}

/** The lines on the page of a record: their keys, and what holds them still. */
function useLinesOn(id: string, box: RefObject<HTMLElement | null>, ids: string[]) {
  const { records, canEdit } = useSource();
  const { questions } = useCrm();
  const { isPart } = useOnPage();
  // Whoever finishes a task sees it at once, and for that its fields have to be known.
  useFields(records, "task");
  const isNear = useNear(box);
  const [isEditing, setEditing] = useState(false);
  const focus = useLineFocus(box, ids);
  const finished = useCallback((act: string) => questions.finishedOn(id, act), [questions, id]);
  function onKeyDown(event: KeyboardEvent) {
    const { target } = event;
    const isOther = event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented;
    // Whoever goes through tasks finishes the one that they are at.
    if (isOther || isPart || !canEdit || event.key.toLowerCase() !== "d") return;
    if (!(target instanceof HTMLElement) || target.matches("input, textarea")) return;
    const line = target.closest<HTMLElement>("[data-task]")?.dataset["task"];
    if (line === undefined) return;
    event.preventDefault();
    const task = records.seen(line) as TaskData | undefined;
    if (event.repeat || !task || task.finished_at) return;
    finished(records.complete({ kind: "task", id: line }, true));
  }
  return {
    kept: focus.kept,
    /** Nothing moves under a pointer that is about to press, or under the cursor. */
    isHeld: isNear || isEditing,
    line: { without: id, finished, editing: setEditing },
    keys: { onKeyDown, onFocus: (event: FocusEvent) => focus.onFocus(event) },
  };
}

/** The line for the next one, which asks what comes next once a deal has nothing left to do. */
function AddHere({
  kind,
  id,
  count,
  box,
}: {
  kind: RecordKind;
  id: string;
  count: number | undefined;
  box: RefObject<HTMLElement | null>;
}) {
  const { records } = useSource();
  const line = useRef<HTMLInputElement>(null);
  const { isAsked, answered } = useQuestion(id, { count, box, line });
  const onKeyDown = useUndoWhileEmpty();
  // The owner of the deal can become another one.
  useSeen(records, id);
  const owner = useOwnerFor()({ kind, id });
  return (
    <div role="presentation" {...(isAsked && { onKeyDown })}>
      <AddTask
        about={{ kind, id }}
        owner={owner}
        label={words[kind].add}
        {...(isAsked && { placeholder: "What comes next?" })}
        onAdded={answered}
        input={line}
      />
    </div>
  );
}

/** What somebody typed into a task that went from here. Their words would be nowhere else. */
function LostHere({ id, shown }: { id: string; shown: string[] }) {
  const { records } = useSource();
  const [stood, setStood] = useState<ReadonlySet<string>>(new Set());
  if (shown.some((one) => !stood.has(one))) setStood(new Set([...stood, ...shown]));
  const { walk } = useCrm().tasks;
  const { isPart } = useOnPage();
  // The one that they go through says it beside this page.
  const beside = isPart ? walk?.ids[walk.at] : undefined;
  const isOf = (one: string) => {
    if (one === beside) return false;
    if (stood.has(one)) return true;
    const task = records.get(one) as TaskData | undefined;
    return (
      !!(task?.finished_at || task?.trashed_at) && !!task.about?.some((about) => about.id === id)
    );
  };
  return <LostTasks {...{ shown, isOf }} />;
}

const Failed = ({ retry }: { retry: () => void }) => (
  <div role="alert" className="flex min-h-(--line-h) items-center justify-between gap-2">
    <p>Could not load the tasks</p>
    <Button variant="outline" size="sm" className="max-sm:h-11" onClick={retry}>
      Retry
    </Button>
  </div>
);

/** What is to do for a record, in its overview: the first few, and the line for one more. */
export function ToDo({
  kind,
  id,
  go,
}: {
  kind: RecordKind;
  id: string;
  go: (part: string) => void;
}) {
  const { records, canEdit } = useSource();
  const few = useList(records, fewOn(id), true);
  const { count = 0 } = few;
  // Whoever only reads has nothing to do with an empty one.
  if (!canEdit && !count && !few.failed) return null;
  return (
    <PartOfRecord
      title={words[kind].title}
      action={
        count > FEW && (
          <More go={() => go("Tasks")} label={`All ${counted(count)} tasks`}>
            All {counted(count)}
          </More>
        )
      }
    >
      <FewTasks {...{ kind, id, few }} />
    </PartOfRecord>
  );
}
function FewTasks({
  kind,
  id,
  few,
}: {
  kind: RecordKind;
  id: string;
  few: ReturnType<typeof useList>;
}) {
  const { records, canEdit } = useSource();
  const box = useRef<HTMLDivElement>(null);
  const ids = few.ids.slice(0, FEW);
  const { isHeld, line, keys } = useLinesOn(id, box, ids);
  useHold(few.list, isHeld);
  useShown(records, ids);
  const isKnown = few.count !== undefined;
  return (
    <div ref={box} role="presentation" {...keys} className="border-t border-hair">
      {!isKnown && !few.failed && (
        <div role="status" aria-label="Loading tasks…" className="border-b border-hair">
          <Coming />
        </div>
      )}
      {!isKnown && few.failed && <Failed retry={few.list.retry} />}
      {ids.length > 0 && (
        <ul aria-label="Tasks">
          {ids.map((one) => (
            <TaskLine key={one} id={one} {...line} />
          ))}
        </ul>
      )}
      {canEdit && <LostHere {...{ id }} shown={ids} />}
      {canEdit && <AddHere {...{ kind, id, box }} count={few.count} />}
    </div>
  );
}

/** Everything that is to do for a record, and below it what was done, the last one first. */
export function TasksOfRecord({ id }: { id: string }) {
  const { records, canEdit } = useSource();
  const kind = useOf(records, id, () => records.get(id)?.kind);
  const box = useRef<HTMLDivElement>(null);
  const [heights] = useState(createLineHeights);
  const open = useList(records, openOn(id), true);
  const done = useList(records, doneOn(id), true);
  // The number at the name of this part, which goes along with the lines.
  const few = useList(records, fewOn(id), true);
  const ids = [...open.ids, ...done.ids];
  const { kept, isHeld, line, keys } = useLinesOn(id, box, ids);
  useHold(open.list, isHeld);
  useHold(done.list, isHeld);
  useHold(few.list, isHeld);
  const isKnown = open.count !== undefined && done.count !== undefined;
  const hasFailed = !isKnown && (open.failed || done.failed);
  const says = () => {
    if (!isKnown) return "Loading tasks…";
    const all = [
      !!open.count && `${counted(open.count)} open`,
      !!done.count && `${counted(done.count)} done`,
    ];
    return all.filter(Boolean).join(", ") || "No tasks yet";
  };
  const lines = { heights, kept, onRecord: line };
  return (
    <div ref={box} role="presentation" {...keys} className="flex flex-col">
      {hasFailed ? (
        <Failed
          retry={() => {
            if (open.failed) open.list.retry();
            if (done.failed) done.list.retry();
          }}
        />
      ) : (
        <p
          role="status"
          className="flex min-h-(--ctl-sm) items-center pb-(--space-2) text-text-2 tabular-nums"
        >
          {says()}
        </p>
      )}
      <div className="border-t border-hair">
        {!!open.count && (
          <TaskLines
            group={{
              ...{ name: "Open", ids: open.ids, count: open.count },
              reach: (seen) => void open.list.reach(seen),
            }}
            {...lines}
            className=""
          />
        )}
        {canEdit && <LostHere {...{ id }} shown={ids} />}
        {canEdit && kind && hasPage(kind) && <AddHere {...{ kind, id, box }} count={open.count} />}
        {!!done.count && (
          <TaskLines
            group={{
              ...{ name: "Done", ids: done.ids, count: done.count },
              reach: (seen) => void done.list.reach(seen),
            }}
            {...lines}
            className=""
          />
        )}
      </div>
    </div>
  );
}
