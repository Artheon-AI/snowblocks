import { createFileRoute } from "@tanstack/react-router";

import { InstanceGate } from "@/app/instance-gate";

export const Route = createFileRoute("/instances/$instanceId/workspaces/$workspaceId")({
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const destination = Route.useParams();
  return <InstanceGate apiBaseUrl={apiBaseUrl} apiClient={apiClient} destination={destination} />;
}
