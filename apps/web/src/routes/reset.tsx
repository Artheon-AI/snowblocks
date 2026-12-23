import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { InstanceStatusScreen } from "@/components/instance-status-screen";
import { holdReset } from "@/lib/reset-link";

export const Route = createFileRoute("/reset")({
  component: ResetRoute,
});

function ResetRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const router = useRouter();
  // However someone leaves, the link stays behind.
  useEffect(
    () => () => {
      if (router.latestLocation.pathname !== "/reset") holdReset(undefined);
    },
    [router],
  );
  return <InstanceStatusScreen {...{ apiBaseUrl, apiClient }} resetting />;
}
