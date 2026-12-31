import { CornerDownLeft } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, type KeyboardEvent, type SyntheticEvent } from "react";

import { useCrm } from "@/features/native-blocks/crm/around";
import { useLine } from "@/features/native-blocks/crm/lines";
import { useSource } from "@/features/records/source";
import { afterPress } from "@/lib/after-press";
import { isComposing } from "@/lib/keys";
import type { Day } from "@/lib/days";
import { useToday } from "@/lib/today";
import { useWhenGone } from "@/lib/use-when-gone";
import type { Line } from "@/sync/records/lines";
import { newTask, readWith, type Chosen } from "./new-line";
import { UnderstoodDay } from "./next-step";
import { useOwnerFor } from "./owner-for";
import type { StepLine } from "./step-lines";
import { useUndoWhileEmpty } from "./use-question";
import { lineOf, type Step } from "./use-step";
import { useTaskLine } from "./use-task-line";

/** The keyboard goes on with the card, without a ring for whoever uses the pointer. */
export function toCard(deal: string, isByPointer = false) {
  const how: object = isByPointer ? { focusVisible: false } : {};
  document.getElementById(`card-${deal}`)?.focus({ preventScroll: true, ...how });
}
/** The line on the card of this deal, while it is open. */
export const fieldOn = (deal: string) =>
  document.getElementById(`card-${deal}`)?.querySelector<HTMLInputElement>("[data-line=step]");

/** What somebody types on a card, with the day that it names below it. */
function Field({
  line,
  name,
  text,
  day,
  type,
  save,
  drop,
  onKeyDown,
}: {
  line: StepLine;
  /** What the deal is called. */
  name: string;
  text: string;
  day: Day | undefined;
  type: (text: string) => void;
  save: () => void;
  drop: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
}) {
  const { steps } = useCrm();
  const input = useRef<HTMLInputElement>(null);
  const isOver = useRef(false);
  const leave = (isSaved: boolean) => {
    if (isOver.current) return;
    isOver.current = true;
    if (isSaved) save();
    else drop();
    steps.close(line);
  };
  const latest = useRef(leave);
  useLayoutEffect(() => void (latest.current = leave));
  // A line that goes while somebody types in it is left as well.
  useWhenGone(() => leave(true));
  useLayoutEffect(() => {
    input.current!.focus({ preventScroll: true });
    input.current!.select();
  }, []);
  return (
    <div
      onClick={stop}
      onPointerDown={stop}
      // The space around the words belongs to them.
      onMouseDown={(event) => event.target !== input.current && event.preventDefault()}
      // The menu of the browser has what can be done with words.
      onContextMenu={stop}
      className="-mx-1 flex cursor-text flex-col rounded-md bg-popover px-2 py-1 text-foreground outline-2 -outline-offset-1 outline-ring outline-solid select-text"
    >
      <input
        ref={input}
        value={text}
        aria-label={line.isAsked ? `What comes next for ${name}` : `Next step for ${name}`}
        placeholder={line.isAsked ? "What comes next?" : "Send proposal, Friday"}
        autoComplete="off"
        enterKeyHint="done"
        data-line="step"
        onChange={(event) => type(event.target.value)}
        onBlur={(event) => {
          // They look at another window, and come back to it.
          if (document.activeElement === event.target) return;
          afterPress(() => latest.current(true));
        }}
        onKeyDown={(event) => {
          if (isComposing(event.nativeEvent)) return;
          onKeyDown?.(event);
          event.stopPropagation();
          if (event.key !== "Enter" && event.key !== "Escape") return;
          event.preventDefault();
          if (event.repeat) return;
          leave(event.key === "Enter");
          toCard(line.deal);
        }}
        className="h-(--ctl-xs) w-full min-w-0 bg-transparent outline-none placeholder:text-text-3 max-sm:h-9 max-sm:text-base"
      />
      <span className="flex h-5 items-center justify-between gap-2">
        <UnderstoodDay day={day} />
        {text.trim() && <CornerDownLeft aria-hidden className="size-3 shrink-0 text-icon" />}
      </span>
    </div>
  );
}
const stop = (event: SyntheticEvent) => event.stopPropagation();

type Props = { line: StepLine; name: string; step: Step | undefined };
/** The line of the step that a deal has, or of its next one. */
export const StepField = (props: Props) =>
  props.line.task ? (
    <Changes {...props} task={props.line.task} />
  ) : (
    <Adds {...props} key={props.line.deal} />
  );

function Changes({ line, name, task }: Props & { task: string }) {
  const { text, day, type, save, drop } = useTaskLine(task);
  return <Field {...{ line, name, text, day, type, save, drop }} />;
}

/** Says the next step of a deal in the line that its page has too, for whoever has the deal. */
export function useNewStep(deal: string) {
  const { records, zone } = useSource();
  const { questions, steps } = useCrm();
  const today = useToday(zone);
  const { text, form, setText, save } = useLine(lineOf(deal));
  const chosen = (form as Chosen | undefined) ?? { on: today };
  const ownerFor = useOwnerFor();
  const read = readWith(text, chosen);
  return {
    text,
    day: read.day,
    type: (text: string) => setText(text, text ? chosen : undefined),
    save: () => {
      // What was typed is what counts, also when nothing was drawn since.
      const line: Line | undefined = records.lines.all()[lineOf(deal)];
      const read = readWith(line?.text ?? "", (line?.form as Chosen | undefined) ?? chosen);
      if (!read.title) {
        if (line?.text) setText("");
        return;
      }
      const about = [{ kind: "deal", id: deal }];
      const one = newTask(read, { owner: ownerFor(about[0]), about });
      const { title, day } = read;
      steps.add(deal, { id: one.id, title, day, saw: records.get(deal) });
      void save({
        ...{ operation: crypto.randomUUID(), called: title, one, text: line!.text },
        ...{ from: lineOf(deal), form: line?.form ?? chosen },
      }).then(() => {
        const { sent = [] } = records.lines.all()[lineOf(deal)] ?? {};
        if (sent.some((it) => it.one.id === one.id && it.problem)) steps.notAdded(deal, one.id);
      });
      setText("");
      questions.answered(deal);
    },
    drop: () => setText(""),
  };
}
function Adds({ line, name, step }: Props) {
  const { questions, steps } = useCrm();
  const { text, day, type, save, drop } = useNewStep(line.deal);
  const undoWhileEmpty = useUndoWhileEmpty();
  const isTyped = !!text;
  useEffect(() => {
    if (!line.isAsked) return;
    // A colleague said it meanwhile, or the finish does not count any more.
    if (step && !step.isNew) questions.answered(line.deal);
    if (questions.of(line.deal) || isTyped) return;
    if (fieldOn(line.deal) === document.activeElement) toCard(line.deal);
    steps.close(line);
  }, [questions, steps, line, step, isTyped]);
  return (
    <Field
      {...{ line, name, text, day, type }}
      save={() => {
        save();
        // Without an answer the question waits on the page of the deal.
        steps.leaveQuestion(line.deal);
      }}
      drop={() => {
        drop();
        steps.leaveQuestion(line.deal);
      }}
      {...(line.isAsked && { onKeyDown: undoWhileEmpty })}
    />
  );
}
