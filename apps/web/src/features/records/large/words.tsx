import { calledAmong } from "@/components/person";
import type { Act } from "@/sync/records/act";
import { hasEnded } from "@/sync/records/jobs";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Job } from "@/sync/records/types";
import { inWords, nameless, small } from "@/features/records/changes";
import { useCounts } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { whyNoneOf } from "@/features/records/where";

const said = (count: number) => count.toLocaleString("en");
const begun = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

type Fields = { kind: string; fields: string[] };
/** The column that stands for what it sets, where a sentence is about one. */
export const columnIn = (records: RecordsOfPage, { kind, fields }: Fields) =>
  records.namedBy(kind, fields)[0] ?? "";
/** What it sets, as people call that: "status" or "source and owner". */
export const namesOf = (records: RecordsOfPage, { kind, fields }: Fields) =>
  inWords(
    records.namedBy(kind, fields).map((column) => {
      const { label } = records.columnOnce({ kind, column }) ?? {};
      return label ? small(label) : nameless;
    }),
  );
/** Whether this message is about a large change, or the undo of one. */
export const isLarge = ({ what, job }: Act) => what.did === "large" || !!job;

/** Why it ended before it was through. */
export function whyEnded({ reason }: Pick<Job, "reason">, isMine: boolean) {
  switch (reason) {
    case "stopped":
    case null:
    case undefined:
      return undefined;
    case "cannot_edit":
      return isMine
        ? "You can no longer change records."
        : "Whoever began it can no longer change records.";
    case "left":
      return "Whoever began it left the workspace.";
    case "field_removed":
      return "Somebody deleted the field meanwhile.";
    case "option_removed":
      return "Somebody removed meanwhile what it was changing to.";
    case "erased":
      return "Somebody who is in it was erased meanwhile.";
    default:
      return "The rest could not be saved.";
  }
}

/** What a message says of a large change: how far it is, and then what became of it. */
export function useLargeWords() {
  const { records, people, me } = useSource();
  const counted = useCounts();
  return (act: Act): { title: string; lines: string[] } => {
    const { does, state, problem, job, fits, isAgain } = act;
    if (act.what.did !== "large" && !job) return { title: "", lines: [] };
    const about =
      act.what.did === "large"
        ? act.what
        : { kind: job!.kind, fields: job!.fields, records: job!.total };
    const { kind } = about;
    const isUndo = does === "undo";
    const isTrash = !about.fields.length;
    const names = namesOf(records, about);
    const all = counted(kind, job?.total ?? about.records);
    const doing = isUndo
      ? "Undoing"
      : isTrash
        ? `Deleting ${counted(kind, 2).replace(/^\S+ /, "")}`
        : `Changing ${names === nameless ? names : begun(names)}`;
    const only = (title: string) => ({ title, lines: [] });
    if (state === "unknown" && !job)
      return only(
        isUndo
          ? "Could not confirm that this was taken back"
          : `Could not confirm that ${all} ${isTrash ? "are being deleted" : "are being changed"}`,
      );
    if (state === "refused") {
      if (fits !== undefined)
        return {
          title: `${counted(kind, fits)} ${fits === 1 ? "fits" : "fit"} by now`,
          lines: [`Nothing was ${isTrash ? "deleted" : "changed"} yet.`],
        };
      if (problem === "forbidden") return only("You can no longer change records.");
      if (isUndo)
        return only(
          problem === "options_for_admins"
            ? "Nothing was taken back. Only the Owner and Admins change stages and reasons."
            : "Nothing of this is left to take back.",
        );
      return only(`Nothing was ${isTrash ? "deleted" : "changed"}. ${whyNoneOf(problem, names)}`);
    }
    if (!job) return only(isUndo ? "Undoing…" : `${doing}, ${all}`);
    const { done, total, changed, skipped, same, waiting_for: first } = job;
    if (!hasEnded(job)) {
      if (job.state === "waiting" && first) {
        const whose =
          first.account_id === me ? "your other" : `${calledAmong(people, first, true)}’s`;
        return only(`Waiting for ${whose} change`);
      }
      return only(`${doing}, ${said(done)} of ${said(total)}`);
    }
    const isStill = (count: number) =>
      isUndo
        ? `${said(count)} stayed as ${count === 1 ? "it was" : "they were"}`
        : `${said(count)} ${count === 1 ? "was" : "were"} skipped`;
    const lines = [
      ...(skipped ? [isStill(skipped)] : []),
      ...(same && !isUndo && !isTrash ? [`${said(same)} said that already`] : []),
    ];
    if (job.state !== "done") {
      const why = whyEnded(job, job.account_id === me);
      const how = job.state === "stopped" ? "Stopped" : "Ended";
      const after = `after ${said(done)} of ${all}`;
      return {
        title: `${how} ${isUndo ? "undoing " : ""}${after}`.replace(
          "Ended undoing",
          "Undoing ended",
        ),
        lines: [...(why ? [why] : []), ...lines],
      };
    }
    const some = counted(kind, changed);
    if (!changed)
      return same === total && !isUndo
        ? only("They all say that already")
        : { title: isUndo ? "Nothing was taken back" : "Nothing was changed", lines };
    if (isTrash) {
      const is = changed === 1 ? "is" : "are";
      const isBack = isUndo && !isAgain;
      return { title: `${some} ${is} ${isBack ? "back" : "in the trash"}`, lines };
    }
    return { title: `${begun(names)} ${isUndo ? "put back" : "changed"} for ${some}`, lines };
  };
}

/** What a line in the history says of it, behind whoever did it. */
export function useLargeLine() {
  const { records } = useSource();
  const counted = useCounts();
  return (
    job: Pick<Job, "kind" | "fields" | "total" | "done" | "changed">,
    { isRunning, isUndo, isBack }: { isRunning: boolean; isUndo: boolean; isBack: boolean },
  ) => {
    const { kind, fields, total, done, changed } = job;
    const isPart = isRunning || done < total;
    const some = isRunning
      ? counted(kind, total)
      : !changed
        ? `none of ${counted(kind, total)}`
        : isPart
          ? `${said(changed)} of ${counted(kind, total)}`
          : counted(kind, changed);
    const so = isRunning ? `, ${said(done)} so far` : "";
    if (!fields.length) {
      if (isBack) return `${isRunning ? "is bringing" : "brought"} back ${some}${so}`;
      return `${isRunning ? "is moving" : "moved"} ${some} to the trash${so}`;
    }
    const names = namesOf(records, job);
    const what = names === nameless ? names : `the ${names}`;
    const does = isUndo
      ? isRunning
        ? "is putting back"
        : "put back"
      : isRunning
        ? "is changing"
        : "changed";
    return `${does} ${what} ${names === nameless ? "for" : "of"} ${some}${so}`;
  };
}
