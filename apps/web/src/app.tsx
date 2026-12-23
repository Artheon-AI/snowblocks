import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
  useRouterState,
  type AnyRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";

import { themeAt } from "@/components/station/navigation";
import { DesktopApp } from "@/components/desktop/connect";
import { subscribe } from "@/lib/browser-store";
import { desktopPlatform } from "@/lib/desktop";
import { newCache } from "@/lib/query-cache";
import { useTheme } from "@/lib/theme";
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

/** From the first frame, also while the instance is asked who is there. */
function AddressTheme({ router }: { router: AnyRouter }) {
  const path = useRouterState({ router, select: ({ location }) => location.pathname });
  // They can choose another one there, and leave the page for a form at the same address.
  const theme = useSyncExternalStore(subscribe, () => themeAt(path));
  useTheme("address", theme);
  return null;
}
const show = (router: AnyRouter, cache: QueryClient) => (
  <QueryClientProvider client={cache}>
    <AddressTheme router={router} />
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
