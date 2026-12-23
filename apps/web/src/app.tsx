import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";

import { DesktopApp } from "@/components/desktop/connect";
import { desktopPlatform } from "@/lib/desktop";
import { routeTree } from "@/routeTree.gen";

export type SnowblocksAppProps = {
  apiBaseUrl?: string | undefined;
  apiClient?: SnowblocksApiClient | undefined;
  initialPath?: string | undefined;
};

export function SnowblocksApp(props: SnowblocksAppProps) {
  if (desktopPlatform())
    return (
      <DesktopApp>
        {(apiBaseUrl, apiClient) => <InstanceApp {...{ apiBaseUrl, apiClient }} />}
      </DesktopApp>
    );
  return <InstanceApp {...props} />;
}

function InstanceApp({ apiBaseUrl, apiClient, initialPath }: SnowblocksAppProps) {
  const [appState] = useState(() => {
    const resolvedBaseUrl = apiBaseUrl ?? window.location.origin;
    const client =
      apiClient ??
      // The page already came from this address, so no other check applies.
      createClientWith(resolvedBaseUrl, (request) => fetch(request));
    const queryClient = new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
          refetchOnWindowFocus: false,
        },
      },
    });
    const router = createRouter({
      routeTree,
      context: {
        apiBaseUrl: resolvedBaseUrl,
        apiClient: client,
      },
      ...(initialPath !== undefined
        ? { history: createMemoryHistory({ initialEntries: [initialPath] }) }
        : {}),
    });

    return { queryClient, router };
  });

  return (
    <QueryClientProvider client={appState.queryClient}>
      <RouterProvider router={appState.router} />
    </QueryClientProvider>
  );
}
