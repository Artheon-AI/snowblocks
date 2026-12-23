import { createFileRoute } from "@tanstack/react-router";

import { InstanceStatusScreen } from "@/app/instance-gate";

export const Route = createFileRoute("/instances/$instanceId/workspaces/$workspaceId")({
  component: WorkspaceRoute,
});

function WorkspaceRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const destination = Route.useParams();
  return (
    <InstanceStatusScreen apiBaseUrl={apiBaseUrl} apiClient={apiClient} destination={destination} />
  );
}
