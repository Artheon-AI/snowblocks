import { createFileRoute } from "@tanstack/react-router";

import { InstanceGate } from "@/app/instance-gate";

export const Route = createFileRoute("/")({
  component: IndexRoute,
});

function IndexRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  return <InstanceGate apiBaseUrl={apiBaseUrl} apiClient={apiClient} />;
}
