import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { createRootRouteWithContext, Outlet } from "@tanstack/react-router";

export type RouterContext = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
});

function RootLayout() {
  return <Outlet />;
}
