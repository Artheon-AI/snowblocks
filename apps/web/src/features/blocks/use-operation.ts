import { useRef, useState } from "react";

import type { Change, Problem } from "@/sync/types";

/**
 * Send one change a person asked for. While its outcome is unknown, trying again
 * repeats the same operation, whatever has changed on screen since. Authority is
 * checked before anything else, so a retry refused for lack of it says nothing
 * about the attempt before. Any other refusal means that nothing was saved.
 */
export function useOperation<Body>(
  send: (body: Body) => Promise<Change | Problem>,
  setPending: (pending: boolean) => void,
) {
  const unanswered = useRef<Body>(undefined);
  const [problem, setProblem] = useState<Problem>();
  return {
    problem,
    run: async (prepare: () => Body) => {
      const retry = unanswered.current !== undefined;
      const body = (unanswered.current ??= prepare());
      setPending(true);
      setProblem(undefined);
      let outcome = await send(body);
      if (retry && (outcome === "unauthorized" || outcome === "forbidden")) outcome = "unknown";
      setPending(false);
      if (outcome !== "unknown") unanswered.current = undefined;
      if (typeof outcome === "string") setProblem(outcome);
      return outcome;
    },
  };
}
