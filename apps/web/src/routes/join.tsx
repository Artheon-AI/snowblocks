import { createFileRoute, useRouter } from "@tanstack/react-router";
import { useEffect } from "react";

import { InstanceStatusScreen } from "@/components/instance-status-screen";
import { hold } from "@/lib/invitation";

export const Route = createFileRoute("/join")({
  component: JoinRoute,
});

function JoinRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const router = useRouter();
  // However someone leaves, by joining, by a link or with Back, the invitation stays behind.
  useEffect(
    () => () => {
      if (router.latestLocation.pathname !== "/join") hold(undefined);
    },
    [router],
  );
  return <InstanceStatusScreen {...{ apiBaseUrl, apiClient }} joining />;
}
