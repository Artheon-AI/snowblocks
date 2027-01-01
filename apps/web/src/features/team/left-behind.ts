import type { components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";

import { numbered } from "@/features/records/changes";
import { privateRequest } from "@/lib/api";
import { knownRefusal } from "@/lib/refusal";
import { useWhileShown } from "@/lib/while-shown";
import { leftKey } from "./queries";
import type { TeamProps } from "./types";

type Counts = Record<string, number>;
/** Somebody who leaves or who left, with the account that their records name. */
export type Leaver = components["schemas"]["Person"] & { account_id: string };

export const totalOf = (counts: Counts) => Object.values(counts).reduce((all, one) => all + one, 0);
/** "740 records and open tasks", or only what there is of the two. */
export function sayLeft(counts: Counts) {
  const all = totalOf(counts);
  const { task = 0 } = counts;
  if (!task) return numbered(all, "record");
  if (task === all) return numbered(all, "open task");
  return `${all.toLocaleString("en")} records and open tasks`;
}

/** Why a handover broke off. Without an answer the last part can have gone over. */
export type Broke = "recipient_unavailable" | "access_changed" | "forbidden" | "unknown";
export type Handover = {
  /** What they still have. Nothing until it is loaded, and not after that failed. */
  left: Counts | "failed" | undefined;
  /** How much went over since this began. */
  moved: number;
  isMoving: boolean;
  broke: Broke | undefined;
};
const before: Handover = { left: undefined, moved: 0, isMoving: false, broke: undefined };

/**
 * What somebody leaves, and handing it over. The instance takes up to 500 at once, so this asks
 * again until nothing is left. It stops with the window, and somebody can go on at any time.
 */
export function useLeftBehind(
  { client, actor, workspace, signedOut, recheck }: TeamProps,
  from: string,
) {
  const whileShown = useWhileShown();
  const cache = useQueryClient();
  const { workspace_id, membership_id } = workspace;
  const [now, setNow] = useState(before);
  const isOpen = useRef(false);
  /** A part without an answer is asked for again under the same name. */
  const attempt = useRef<{ to: string; operation_id: string }>(undefined);
  const change = (next: Partial<Handover>) => {
    if (isOpen.current) setNow((now) => ({ ...now, ...next }));
  };
  const options = (ms: number) => ({
    ...privateRequest,
    signal: AbortSignal.timeout(ms),
    params: { path: { workspace_id } },
  });
  const context = { actor, workspace_id, membership_id };
  const refused = (status: number) => {
    if (status === 401) whileShown(signedOut);
    if (status === 403) whileShown(recheck);
  };

  async function count() {
    try {
      const { data, response } = await client.POST(
        "/api/workspaces/{workspace_id}/records/assigned",
        { ...options(15_000), body: { workspace: context, member: from } },
      );
      refused(response.status);
      return data?.counts;
    } catch {
      // Nobody answered.
      return undefined;
    }
  }
  async function load() {
    change({ left: undefined });
    change({ left: (await count()) ?? "failed" });
  }
  const first = useRef(load);
  useEffect(() => {
    isOpen.current = true;
    void first.current();
    return () => void (isOpen.current = false);
  }, []);

  async function part(to: string): Promise<components["schemas"]["HandedOver"] | Broke> {
    if (attempt.current?.to !== to) attempt.current = { to, operation_id: crypto.randomUUID() };
    const { operation_id } = attempt.current;
    try {
      const answer = await client.POST("/api/workspaces/{workspace_id}/records/hand-over", {
        // Longer than the instance takes at most. Whoever gives up earlier undoes it.
        ...options(65_000),
        body: { workspace: context, operation_id, from, to },
      });
      const why = knownRefusal(answer);
      if (answer.data || why) attempt.current = undefined;
      refused(answer.response.status);
      if (answer.data) return answer.data;
      if (why === "recipient_unavailable" || why === "access_changed") return why;
      return why ? "forbidden" : "unknown";
    } catch {
      return "unknown";
    }
  }
  /** Hands over what is left. Gives how much went, once nothing is left. */
  async function give(to: string) {
    try {
      return await giving(to);
    } finally {
      // The list of who left says how much of it is left, also after the window closed.
      void cache.invalidateQueries({ queryKey: leftKey });
    }
  }
  async function giving(to: string) {
    let { moved } = now;
    let last = typeof now.left === "object" ? totalOf(now.left) : 0;
    change({ isMoving: true, broke: undefined });
    while (isOpen.current) {
      const answer = await part(to);
      if (typeof answer === "string") {
        // The last part can have gone over, so only the instance knows how much is left.
        const left = await count();
        if (answer === "unknown" && left && !totalOf(left)) return moved + last;
        change({ isMoving: false, broke: answer, left: left ?? "failed" });
        return undefined;
      }
      moved += totalOf(answer.moved);
      last = totalOf(answer.left);
      change({ moved, left: answer.left });
      if (!last) return moved;
    }
    return undefined;
  }
  return { ...now, load: () => void load(), give };
}
