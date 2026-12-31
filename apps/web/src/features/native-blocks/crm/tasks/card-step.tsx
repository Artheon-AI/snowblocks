import {
  useEffect,
  useEffectEvent,
  useRef,
  useSyncExternalStore,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react";

import { useCrm } from "@/features/native-blocks/crm/around";
import { NotAdded } from "@/features/native-blocks/crm/not-added";
import { Mark } from "@/features/records/mark";
import { useSource } from "@/features/records/source";
import { isFree } from "@/lib/focus";
import { hasWindow } from "@/lib/keys";
import { cn } from "@/lib/utils";
import { StepField, toCard } from "./step-field";
import { DayOfStep, NoStep, StepBox } from "./step-says";
import { lineOf, useStep, useStepLine } from "./use-step";

/** A finger that rests this long is about to scroll, or thinks better of it. */
const RESTS = 260;
const twoLines = "line-clamp-2 text-pretty wrap-break-word";

const stop = (event: MouseEvent) => event.stopPropagation();

/**
 * The next step of a deal on its card: the box that finishes it, what is to do and until when. A
 * press on the words opens the line in which somebody changes them or says the first one.
 */
export function CardStep({
  id,
  name,
  isShown,
  isCopy = false,
  children,
}: {
  id: string;
  name: string;
  /** The cards show this field. The menu opens its line without that. */
  isShown: boolean;
  isCopy?: boolean | undefined;
  /** What stands in its place while the deal rests. */
  children?: ReactNode;
}) {
  const { records } = useSource();
  const { steps } = useCrm();
  const now = useStep(id);
  const line = useSyncExternalStore(steps.watch, () => steps.lineOf(id));
  useAsking(id, now);
  const { sent, text } = useStepLine(id);
  if (isCopy) return now.isResting ? children : isShown && <Says {...{ id, now }} isCopy />;
  return (
    <>
      {line ? (
        <StepField key={line.task ?? "new"} {...{ line, name }} step={now.step} />
      ) : now.isResting ? (
        children
      ) : (
        isShown && <Says {...{ id, now }} />
      )}
      {sent.length > 0 && (
        <div role="presentation" onClick={stop}>
          <NotAdded
            line={lineOf(id)}
            isFree={!text.trim()}
            isNarrow
            change={(it) => {
              records.lines.change(lineOf(id), () => ({ text: it.text, form: it.form }));
              steps.open({ deal: id });
            }}
          />
        </div>
      )}
    </>
  );
}

/** Asks what comes next once somebody finished the last step on this card. */
function useAsking(id: string, { question, step, canSay }: ReturnType<typeof useStep>) {
  const { steps } = useCrm();
  const finish = useSyncExternalStore(steps.watch, () => steps.finishOf(id));
  const isAsked = !!question && question.by === finish && !step && canSay;
  const ask = useEffectEvent(() => {
    const card = document.getElementById(`card-${id}`);
    const isIdle = isFree() || !!card?.contains(document.activeElement);
    // Whoever is at something else by now goes on there. The page of the deal still asks.
    if (!isIdle || hasWindow() || steps.line()) return steps.leaveQuestion(id);
    steps.open({ deal: id, isAsked: true });
  });
  useEffect(() => {
    if (isAsked) ask();
  }, [isAsked]);
}

function Says({
  id,
  now: { step, isComing, hasEnded, canSay, cell },
  isCopy = false,
}: {
  id: string;
  now: ReturnType<typeof useStep>;
  isCopy?: boolean;
}) {
  const { steps } = useCrm();
  /** When a finger came down on it. */
  const touched = useRef(0);
  const isByPointer = useRef(false);
  if (hasEnded) return null;
  const open = (event: MouseEvent) => {
    // With one of these keys they tick the card, or open its deal in a tab.
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.stopPropagation();
    steps.open({ deal: id, ...(step && { task: step.id }) });
  };
  const canChange = canSay && !isCopy && !step?.isNew && !step?.isDone;
  return (
    <div
      onPointerDownCapture={({ pointerType, timeStamp }: PointerEvent) =>
        void (touched.current = pointerType === "touch" ? timeStamp : 0)
      }
      onClickCapture={(event: MouseEvent) => {
        if (!(event.target as Element).closest("button")) return;
        isByPointer.current = event.detail > 0;
        const hasRested = !!touched.current && event.timeStamp - touched.current > RESTS;
        // The second press of a quick two would be for the step that comes next.
        if (!hasRested && event.detail < 2) return;
        event.preventDefault();
        event.stopPropagation();
      }}
      className="flex min-h-6 items-start gap-2 py-0.5"
    >
      {isComing ? (
        <span className="mt-1 skeleton h-3 w-32 rounded-xs" aria-label="Loading…" />
      ) : step ? (
        <>
          <span role="presentation" onClick={stop} className="mx-0.5 mt-px flex">
            <StepBox
              {...{ step }}
              isStill={!canSay || isCopy}
              finished={(act) => {
                steps.finished(id, act);
                // The box goes, and the keyboard stays on the card.
                toCard(id, isByPointer.current);
              }}
              // For a finger it ends where the words begin.
              className="max-sm:after:-right-2.75 max-sm:after:-left-4.75"
            />
          </span>
          <Mark {...{ cell }} className="mt-[7px]" />
          {canChange ? (
            <button
              type="button"
              title={step.title}
              onClick={open}
              className="relative min-w-0 flex-1 cursor-text rounded-sm text-left max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-2.5"
            >
              <span className={twoLines}>{step.title}</span>
            </button>
          ) : (
            <span
              title={step.title}
              className={cn("min-w-0 flex-1", twoLines, step.isDone && "text-text-3 line-through")}
            >
              {step.title}
            </span>
          )}
          <DayOfStep day={step.day} />
        </>
      ) : canSay && !isCopy ? (
        <button
          type="button"
          onClick={open}
          className="relative flex min-w-0 flex-1 cursor-text rounded-sm px-0.5 text-left hover:text-foreground max-sm:after:absolute max-sm:after:inset-x-0 max-sm:after:-inset-y-2.5 [&:hover_*]:text-foreground"
        >
          <NoStep className="gap-2.5" />
        </button>
      ) : (
        <span className="flex min-w-0 px-0.5">
          <NoStep className="gap-2.5" />
        </span>
      )}
    </div>
  );
}
