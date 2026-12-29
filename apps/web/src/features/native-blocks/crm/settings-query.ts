import { useQuery } from "@tanstack/react-query";

import type { TeamProps } from "@/features/team/types";
import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

export const crmSettings = ["crm-settings"];

/** The settings of the CRM of a workspace. */
export function useCrmSettings({ client, actor, workspace, signedOut, recheck }: TeamProps) {
  const whileShown = useWhileShown();
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  return useQuery({
    queryKey: [...crmSettings, context],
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
