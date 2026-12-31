import { useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from "react";

import { useCrm } from "@/features/native-blocks/crm/around";
import { NotAdded } from "@/features/native-blocks/crm/not-added";
import type { EditorProps, Leaving } from "@/features/records/leaving";
import { Mark } from "@/features/records/mark";
import { needsYou } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { BelowCell } from "@/features/records/table/cell";
import type { OwnCell, OwnCells } from "@/features/records/table/own-cell";
import { isComposing } from "@/lib/keys";
import type { RecordKind } from "@/lib/place";
import { useWhenGone } from "@/lib/use-when-gone";
import { cn } from "@/lib/utils";
import { useNewStep } from "./step-field";
import { DayOfStep, NoStep, StepBox, StepLine } from "./step-says";
import { TaskNotices } from "./task-notices";
import { lineOf, stepNow, useStep, useStepLine } from "./use-step";
import { useTaskLine } from "./use-task-line";

/** The columns of a table that say more than a value: the next step of a deal. */
export function useOwnCells(kind: RecordKind): OwnCells {
  const { records, canEdit } = useSource();
  const crm = useCrm();
  return useMemo(() => {
    const now = (id: string) => stepNow(records, crm, id);
    const step: OwnCell = {
      opens: (id) => canEdit && now(id).opens,
      keeps: (id) =>
        canEdit && now(id).opens && now(id).task
          ? "A next step is not emptied. Finish it, or change its words."
          : undefined,
      takesNothing: "A next step is typed, not pasted.",
      ...{ Shows, Edits, Line: StepLine },
    };
    const all: Record<RecordKind, OwnCells> = {
      ...{ company: {}, contact: {} },
      deal: { next_step: step },
    };
    return all[kind];
  }, [records, canEdit, crm, kind]);
}

const Shows: OwnCell["Shows"] = ({ id, isActive, edit, leave }) => {
  const { records, canEdit } = useSource();
  const { deal, step, isComing, hasEnded, isResting, cell } = useStep(id);
  const { sent, text } = useStepLine(id);
  /** The second press of a quick two would be for the step that comes next. */
  const isSecond = ({ detail }: { detail: number }) => detail > 1;
  const failed = sent.some(({ problem }) => problem);
  const asks = needsYou(cell);
  return (
    <>
      {hasEnded ? null : isComing ? (
        <span aria-label="Loading…" className="h-3 w-3/5 rounded-xs bg-(--wash-on)" />
      ) : step ? (
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span
            // The keyboard stays in the table.
            data-no-focus
            role="presentation"
            onClickCapture={(event) => {
              if (!isSecond(event)) return;
              event.preventDefault();
              event.stopPropagation();
            }}
            className="flex"
          >
            <StepBox {...{ step }} isStill={!canEdit || !!deal?.trashed_at} isInTable />
          </span>
          <span
            title={step.title}
            className={cn("truncate", step.isDone && "text-text-3 line-through")}
          >
            {step.title}
          </span>
          <DayOfStep day={step.day} className="ml-auto pl-1" />
        </span>
      ) : (
        !isResting && <NoStep />
      )}
      <Mark cell={failed && !asks ? { ...cell, state: "refused" } : cell} className="ml-auto" />
      {isActive && (asks || failed) && (
        <BelowCell>
          {asks && step && (
            <div className="p-3 pb-1">
              <TaskNotices id={step.id} isBare done={() => leave("here")} />
            </div>
          )}
          {failed && (
            <NotAdded
              line={lineOf(id)}
              isFree={!text.trim()}
              isNarrow
              change={(it) => {
                records.lines.change(lineOf(id), () => ({
                  text: it.text,
                  form: it.form,
                }));
                edit();
              }}
              className="p-2"
            />
          )}
        </BelowCell>
      )}
    </>
  );
};

type EditsProps = ComponentProps<OwnCell["Edits"]>;
/** What they type goes to the task that stood there when it opened, or it makes a new one. */
function Edits({ id, ...props }: EditsProps) {
  const { records } = useSource();
  const crm = useCrm();
  const [task] = useState(() => stepNow(records, crm, id).task);
  return task ? <Changes {...props} id={task} /> : <Adds {...props} id={id} />;
}
function Changes({ id, typed, ...props }: EditsProps) {
  const line = useTaskLine(id);
  return <Field {...props} {...{ line }} begin={typed} />;
}
function Adds({ id, typed, ...props }: EditsProps) {
  const line = useNewStep(id);
  // What they wrote there earlier and did not add stays before it.
  const begin = typed && line.text.trim() ? `${line.text.trimEnd()} ${typed}` : typed;
  return <Field {...props} {...{ line }} begin={line.text.trim() ? begin || undefined : begin} />;
}

function Field({
  line,
  begin,
  label,
  leave,
}: Pick<EditorProps, "label" | "leave"> & {
  line: { text: string; type: (text: string) => void; save: () => void; drop: () => void };
  /** With this text it starts in place of the one that is there. */
  begin: string | undefined;
}) {
  const input = useRef<HTMLInputElement>(null);
  const isOver = useRef(false);
  const hasBegun = useRef(false);
  function end(isSaved: boolean, to?: Leaving) {
    if (isOver.current) return;
    isOver.current = true;
    if (isSaved) line.save();
    else line.drop();
    if (to) leave(to);
  }
  // However somebody leaves the cell, what they typed is saved.
  useWhenGone(() => end(true));
  useLayoutEffect(() => {
    input.current!.focus({ preventScroll: true });
    if (hasBegun.current) return;
    hasBegun.current = true;
    if (begin === undefined) input.current!.select();
    else line.type(begin);
    // It is about the moment in which it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      ref={input}
      aria-label={label}
      autoComplete="off"
      enterKeyHint="done"
      placeholder="Send proposal, Friday"
      value={line.text}
      onChange={(event) => line.type(event.target.value)}
      onKeyDown={(event) => {
        if (isComposing(event.nativeEvent)) return;
        const { key, shiftKey } = event;
        event.stopPropagation();
        if (key !== "Enter" && key !== "Escape" && key !== "Tab") return;
        event.preventDefault();
        if (event.repeat) return;
        if (key === "Tab") end(true, shiftKey ? "left" : "right");
        else end(key === "Enter", key === "Enter" ? "down" : "here");
      }}
      // The cell around it has the outline.
      className="h-full w-full min-w-0 bg-popover px-2 font-normal outline-none placeholder:text-text-3"
    />
  );
}
