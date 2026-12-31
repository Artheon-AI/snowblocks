import limit from "@catalog/file-limit.json";
import type { TransferProblem } from "@/sync/transfers/types";
import type { Upload } from "@/sync/records/uploads";

const notAccepted = "This was not accepted. Check your access and try again.";
const most = String(limit / 1024 / 1024);

/** Why content did not get to where it should. Nothing if somebody stopped it. */
export const whyOf: Record<TransferProblem, string> = {
  stopped: "",
  unreadable: "This file can’t be read any more. Choose it again.",
  too_large: `It is larger than ${most} MB.`,
  lost: "The connection was lost.",
  no_folder: "This server can’t take files right now.",
  missing: "This file is missing on the server.",
  gone: "This file is not there any more.",
  refused: notAccepted,
  server_too_old: "This server is too old for files. Update it, then try again.",
  app_too_old: "This app is too old for files. Update it, then try again.",
  not_saved: "It could not be saved in Downloads.",
};
/** Why a file is not on its record. */
export function whyNot({ problem, about, size }: Upload) {
  if (!problem) return "";
  if (problem.of === "content" && problem.is === "not_saved")
    return "This server has no room for more files.";
  if (problem.of === "content")
    return problem.is === "too_large"
      ? `It has ${String(Math.ceil(size / 1024 / 1024))} MB, and ${most} MB is the most.`
      : whyOf[problem.is];
  if (problem.problem === "trashed") return `This ${about.kind} is in the trash.`;
  if (problem.problem !== "missing") return notAccepted;
  return problem.field ? `This ${about.kind} is not there any more.` : "It took too long.";
}
/** Whether the same can work another time. */
export const canTryAgain = ({ problem }: Upload) =>
  problem?.of !== "content" || !["too_large", "unreadable"].includes(problem.is);
