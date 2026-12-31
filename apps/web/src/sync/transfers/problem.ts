import type { components } from "@snowblocks/api-client";

import type { TransferProblem } from "./types";

type Said = components["schemas"]["Failure"]["error"];
const known: Partial<Record<Said, TransferProblem>> = {
  file_too_large: "too_large",
  no_file_folder: "no_folder",
  // On upload the destination that could not save it is the server.
  no_room: "not_saved",
  file_missing: "missing",
  file_unavailable: "gone",
  // It heard nothing for a while, or cannot answer now.
  ...{ upload_idle: "lost", updating: "lost", unavailable: "lost", busy: "lost" },
};
/** What the server said about content, or what stands before it. A proxy gives no reason. */
export function problemOf({
  status,
  error,
}: {
  status?: number;
  error?: unknown;
}): TransferProblem {
  if (typeof error === "string") return known[error as Said] ?? "refused";
  return status === 413 ? "too_large" : "lost";
}
