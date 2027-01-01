import limit from "@catalog/file-limit.json";
import type { TransferProblem } from "@/sync/transfers/types";
import type { RecordsOfPage } from "@/sync/records/records";
import type { Upload } from "@/sync/records/uploads";
import { sizeAbove } from "./file";

const notAccepted = "This was not accepted. Check your access and try again.";
const most = String(limit / 1024 / 1024);

/** Why content did not get to where it should. Nothing if somebody stopped it. */
export const whyOf: Record<TransferProblem, string> = {
  stopped: "",
  unreadable: "This file can’t be read any more. Choose it again.",
  too_large: `It is larger than ${most} MB.`,
  folder: "This is a folder. Add the files in it instead.",
  lost: "The connection was lost.",
  no_folder: "This server can’t take files right now.",
  no_room: "This server has no room for more files.",
  missing: "This file is missing.",
  gone: "This file is not there any more.",
  refused: notAccepted,
  server_too_old: "This server is too old for files. Update it, then try again.",
  app_too_old: "This app is too old for files. Update it, then try again.",
  not_saved: "It could not be saved in Downloads.",
};
/** Where the record of a file is. The server only says that nothing can go there. */
export type Where = "trash" | "gone" | "there";
/** Where a record is, as far as this page knows. */
export const whereIs = (records: RecordsOfPage, id: string): Where =>
  records.isMissing(id) ? "gone" : records.get(id)?.trashed_at ? "trash" : "there";

/** Why a file is not on its record. */
export function whyNot({ problem, about, size }: Upload, where: Where) {
  if (!problem) return "";
  if (problem.of === "content")
    return problem.is === "too_large"
      ? `It has ${sizeAbove(size)}, and ${most} MB is the most.`
      : whyOf[problem.is];
  const isOfRecord = problem.problem === "missing" && problem.field;
  if (problem.problem === "trashed" || isOfRecord) {
    if (where === "gone") return `This ${about.kind} is not there any more.`;
    return `This ${about.kind} ${where === "trash" ? "is" : "was"} in the trash.`;
  }
  return problem.problem === "missing" ? "It took too long." : notAccepted;
}
/** Whether the same can work another time. */
export const canTryAgain = ({ problem }: Upload) =>
  problem?.of !== "content" || !["too_large", "unreadable", "folder"].includes(problem.is);
