import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";

import type { TeamProps } from "@/features/team/types";
import { privateRequest } from "@/lib/api";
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
