import { createFileRoute } from "@tanstack/react-router";
import { useEffect } from "react";

import { InstanceStatusScreen } from "@/components/instance-status-screen";
import { hold } from "@/lib/invitation";

export const Route = createFileRoute("/join")({
  component: JoinRoute,
});

function JoinRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  // However someone leaves, by joining, by a link or with Back, the invitation stays behind.
  useEffect(
    () => () => {
      if (window.location.pathname !== "/join") hold(undefined);
    },
    [],
  );
  return <InstanceStatusScreen {...{ apiBaseUrl, apiClient }} joining />;
}
