import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@snowblocks/api-client";
import { useCallback, useMemo } from "react";

import { useSource } from "@/features/records/source";
import type { TeamProps } from "@/features/team/types";
import { ask, privateRequest, type Problem } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

export const crmSettings = ["crm-settings"];

/** The settings of the CRM of a workspace. With `enabled` false nobody asks for them by itself. */
export function useCrmSettings(
  { client, actor, workspace, signedOut, recheck }: TeamProps,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    queryKey: [...crmSettings, context],
    enabled,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/workspaces/{workspace_id}/crm/settings", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403 && !signal.aborted) whileShown(recheck);
      if (!data) throw new Error("Settings unavailable");
      return data;
    },
  });
}

type Change = Omit<components["schemas"]["ChangeCrmSettings"], "workspace">;
/** Changes them one by one. */
export function useChangeSettings({ client, actor, workspace, signedOut, recheck }: TeamProps) {
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const { records } = useSource();
  const { workspace_id, membership_id } = workspace;
  /** Says why it was not saved. What the instance has now is shown, whatever was asked for. */
  async function send(change: Change) {
    const why = await ask(
      () =>
        client.POST("/api/workspaces/{workspace_id}/crm/settings/change", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          params: { path: { workspace_id } },
          body: { workspace: { actor, workspace_id, membership_id }, ...change },
        }),
      () => whileShown(signedOut),
    );
    if (why === "forbidden") whileShown(recheck);
    await cache.invalidateQueries({ queryKey: crmSettings });
    return why;
  }
  /** Something was changed, and ⌘Z does this. No history has it, so it is another change. */
  const changed = (called: string, back: () => Promise<Problem | undefined>) =>
    records.changedSetting(called, async () => {
      const problem = await back();
      return problem === "unknown" ? undefined : problem ? { problem } : {};
    });
  return { send, changed };
}

const none: Record<string, string> = {};
/** What the other currencies are worth, once somebody asked. */
export function useRates(props: TeamProps) {
  const { data, refetch } = useCrmSettings(props, { enabled: false });
  const all = data?.currencies;
  const rates = useMemo(
    () =>
      all
        ? Object.fromEntries(all.flatMap(({ currency, rate }) => (rate ? [[currency, rate]] : [])))
        : none,
    [all],
  );
  const askRates = useCallback(() => void refetch(), [refetch]);
  return { rates, askRates };
}
