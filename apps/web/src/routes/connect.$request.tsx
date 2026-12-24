import { createFileRoute } from "@tanstack/react-router";

import { InstanceGate } from "@/app/instance-gate";
import { NoTerminal } from "@/features/instance/approve-terminal";

export const Route = createFileRoute("/connect/$request")({
  component: ConnectRoute,
});

/** The link that a terminal shows, for someone to let it sign in. */
function ConnectRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const { request } = Route.useParams();
  // Another site must not dress this approval up inside its own page.
  if (window.top !== window.self) return <NoTerminal />;
  return <InstanceGate {...{ apiBaseUrl, apiClient }} terminal={request} />;
}
