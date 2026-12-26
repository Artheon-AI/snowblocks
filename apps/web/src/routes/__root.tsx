import type { SnowblocksApiClient } from "@snowblocks/api-client";
import { createRootRouteWithContext, Outlet, useMatches } from "@tanstack/react-router";

import { InstanceGate } from "@/app/instance-gate";
import { Page } from "@/components/landing";

export type RouterContext = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
};

export const Route = createRootRouteWithContext<RouterContext>()({
  component: RootLayout,
  notFoundComponent: () => <Page title="Page not found" text="There is nothing at this address." />,
});

/** All these pages share one gate, so going from one to another does not ask again who is here. */
function RootLayout() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const page = useMatches({ select: (matches) => matches.at(-1)! });
  // An approval has a page of its own, and so does an address that leads nowhere.
  if (
    page.routeId === "/authorize" ||
    page.routeId === "/connect/$request" ||
    page.routeId === "/agent/$request" ||
    page.routeId === "__root__"
  )
    return <Outlet />;
  return (
    <>
      <InstanceGate
        {...{ apiBaseUrl, apiClient }}
        {...(page.routeId === "/instances/$instanceId/workspaces/$workspaceId" && {
          destination: page.params,
        })}
        joining={page.routeId === "/join"}
        resetting={page.routeId === "/reset"}
        settingUp={page.routeId === "/setup"}
        creating={page.routeId === "/create"}
      />
      <Outlet />
    </>
  );
}
