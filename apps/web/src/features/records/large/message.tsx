import { Toast } from "@base-ui/react/toast";

import type { Act } from "@/sync/records/act";
import { hasEnded } from "@/sync/records/jobs";
import { Action, Bar } from "@/features/records/message-bar";
import { Progress } from "@/features/records/progress";
import { useSource } from "@/features/records/source";
import { useLargeWords } from "./words";

/** A large change of this person: how far it is, and then what became of it and what they can do. */
export function LargeMessage({ act }: { act: Act }) {
  const { records, canEdit, open } = useSource();
  const { close } = Toast.useToastManager();
  const { title, lines } = useLargeWords()(act);
  const { id, does, state, job, fits, change, what } = act;
  const isRunning = !!job && !hasEnded(job);
  const go = (then: () => void) => () => {
    close(id);
    then();
  };
  const isUndo = does === "undo";
  const canGoOn = isUndo && state === "stopped";
  return (
    <Bar
      actions={
        <>
          {state === "unknown" && !isRunning && <Action act={records.askAgain}>Try again</Action>}
          {isRunning &&
            (act.isStopping ? (
              <Action>Stopping…</Action>
            ) : (
              <Action act={() => records.stop(id)}>Stop</Action>
            ))}
          {canEdit && fits !== undefined && fits > 0 && (
            <Action act={go(() => records.large.again(id))}>
              {`${does === "delete" ? "Delete" : "Change"} ${fits.toLocaleString("en")}`}
            </Action>
          )}
          {job && !isRunning && (
            <>
              {canEdit && canGoOn && <Action act={go(() => records.goOn(id))}>Go on</Action>}
              {canEdit && !canGoOn && change && job.changed > 0 && (
                <Action act={go(() => void records.undo(change, what))}>Undo</Action>
              )}
              <Action act={go(() => open("changes", job.changed && job.run ? job.run : job.id))}>
                Look
              </Action>
            </>
          )}
        </>
      }
    >
      <p className="tabular-nums">{title}</p>
      {lines.map((line) => (
        <p key={line} className="text-text-2 tabular-nums">
          {line}
        </p>
      ))}
      {isRunning && job.state !== "waiting" && (
        <Progress label={title} all={job.total} done={job.done} className="my-1" />
      )}
    </Bar>
  );
}
