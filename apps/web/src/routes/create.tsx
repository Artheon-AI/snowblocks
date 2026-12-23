import { createFileRoute } from "@tanstack/react-router";

import { InstanceStatusScreen } from "@/app/instance-gate";

/** Where someone goes who wants a new workspace, also through setup or sign-in. */
export const Route = createFileRoute("/create")({
  component: CreateRoute,
});

function CreateRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  return <InstanceStatusScreen {...{ apiBaseUrl, apiClient }} creating />;
}
