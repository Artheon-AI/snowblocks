import { createFileRoute, Link } from "@tanstack/react-router";

import { InstanceStatusScreen } from "@/components/instance-status-screen";

export const Route = createFileRoute("/")({
  component: IndexRoute,
});

function IndexRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  return (
    <>
      <InstanceStatusScreen apiBaseUrl={apiBaseUrl} apiClient={apiClient} />
      {/* PROTOTYPE ONLY. The desktop app has no address bar, so this is its way in. */}
      <Link
        to="/prototype"
        className="fixed right-4 bottom-4 rounded-md bg-neutral-900 px-3 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-neutral-700"
      >
        Open the shell prototype
      </Link>
    </>
  );
}
