import { createFileRoute } from "@tanstack/react-router";

import { InstanceStatusScreen } from "@/components/instance-status-screen";

export const Route = createFileRoute("/join")({
  component: JoinRoute,
});

function JoinRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  return <InstanceStatusScreen {...{ apiBaseUrl, apiClient }} joining />;
}
