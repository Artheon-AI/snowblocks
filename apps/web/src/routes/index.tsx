import { createFileRoute } from "@tanstack/react-router";

import { InstanceStatusScreen } from "@/app/instance-gate";

export const Route = createFileRoute("/")({
  component: IndexRoute,
});

function IndexRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  return <InstanceStatusScreen apiBaseUrl={apiBaseUrl} apiClient={apiClient} />;
}
