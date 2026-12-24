import { useState } from "react";

import type { Problem } from "@/lib/api";
import { knownRefusal } from "@/lib/refusal";
import { useWhileShown } from "@/lib/while-shown";
import type { Failed } from "./invitation-copy";
import type { useInvitations } from "./queries";
import type { TeamProps } from "./types";

type Answer<T> = { data?: T; error?: { error: Problem }; response: Response };

/** Send one change of the invitations, and read what is there now before saying how it went. */
export function useChange(
  { signedOut, recheck }: TeamProps,
  list: ReturnType<typeof useInvitations>,
) {
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState<Failed>();
  async function send<T>(
    act: Failed["act"],
    about: Failed["about"],
    request: () => Promise<Answer<T>>,
  ) {
    setPending(true);
    setFailed(undefined);
    let answer: Answer<T> | undefined;
    try {
      answer = await request();
    } catch {
      // Nobody answered. The change may have been saved.
    }
    if (answer?.response.status === 401) whileShown(signedOut);
    if (answer?.response.status === 403) whileShown(recheck);
    const now = (await list.refetch()).data;
    setPending(false);
    if (answer?.response.ok) return { data: answer.data, now };
    const known = answer && knownRefusal(answer);
    setFailed({ act, about, problem: known ?? "unknown" });
    return { problem: known ?? ("unknown" as const) };
  }
  return { pending, failed, setFailed, send };
}
