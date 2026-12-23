import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
  type AnyRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import { useState } from "react";

import { DesktopApp } from "@/features/connections/desktop-app";
import { desktopPlatform } from "@/lib/desktop";
import { newCache } from "@/lib/query-cache";
import { routeTree } from "@/routeTree.gen";

export type SnowblocksAppProps = {
  apiBaseUrl?: string | undefined;
  apiClient?: SnowblocksApiClient | undefined;
  initialPath?: string | undefined;
};

export function SnowblocksApp(props: SnowblocksAppProps) {
  if (desktopPlatform()) return <DesktopApp start={start} show={show} />;
  return <InstanceApp {...props} />;
}

function start(apiBaseUrl: string, apiClient: SnowblocksApiClient, history?: RouterHistory) {
  return createRouter({
    routeTree,
    context: { apiBaseUrl, apiClient },
    ...(history && { history }),
  });
}
/** Every link and every navigation is checked against the routes that exist. */
declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof start>;
  }
}

const show = (router: AnyRouter, cache: QueryClient) => (
  <QueryClientProvider client={cache}>
    <RouterProvider router={router} />
  </QueryClientProvider>
);

function InstanceApp({ apiBaseUrl, apiClient, initialPath }: SnowblocksAppProps) {
  const [{ router, cache }] = useState(() => {
    const address = apiBaseUrl ?? window.location.origin;
    // The page already came from this address, so no other check applies.
    const client = apiClient ?? createClientWith(address, (request) => fetch(request));
    const history =
      initialPath === undefined
        ? undefined
        : createMemoryHistory({ initialEntries: [initialPath] });
    return { cache: newCache(), router: start(address, client, history) };
  });
  return show(router, cache);
}
