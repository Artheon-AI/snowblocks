import { LEVEL, type components } from "@snowblocks/api-client";

import { knownRefusal } from "./refusal";

/** Why a change did not happen. After "unknown" it may have. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";

/** Nothing keeps an answer about a person, and it never goes elsewhere. */
export const privateRequest = {
  cache: "no-store",
  redirect: "error",
  mode: "same-origin",
  headers: LEVEL,
} as const;
type Answer = { error?: { error: Problem }; response: Response };

/** Send one change. Says nothing if it happened, and otherwise what is known about why not. */
export async function ask(request: () => Promise<Answer>, signedOut: () => void) {
  let answer: Answer;
  try {
    answer = await request();
  } catch {
    // Nobody answered. The change may have been saved.
    return "unknown" as const;
  }
  if (answer.response.ok) return undefined;
  if (answer.response.status === 401) signedOut();
  return knownRefusal(answer) ?? "unknown";
}
