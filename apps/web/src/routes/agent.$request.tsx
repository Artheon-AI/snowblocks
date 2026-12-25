import { createFileRoute } from "@tanstack/react-router";

import { InstanceGate } from "@/app/instance-gate";
import { NoAgent } from "@/features/instance/approve-agent";

export const Route = createFileRoute("/agent/$request")({
  component: AgentRoute,
});

/** Where an agent sends someone's browser, for them to let it work as them. */
function AgentRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const { request } = Route.useParams();
  // Another site must not dress this up inside its own page. The instance also sends someone here
  // with a request that nobody can allow, and then nobody has to sign in to hear that.
  if (window.top !== window.self || !/^[0-9a-f]{32}$/.test(request)) return <NoAgent />;
  return <InstanceGate {...{ apiBaseUrl, apiClient }} agent={request} />;
}
