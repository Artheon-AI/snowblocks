import { createSnowblocksClient, type SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryHistory, createRouter, RouterProvider } from "@tanstack/react-router";
import { useState } from "react";

import { resolveClientApiBaseUrl } from "@/lib/config";
import { routeTree } from "@/routeTree.gen";

export type SnowblocksAppProps = {
  apiBaseUrl?: string | undefined;
  apiClient?: SnowblocksApiClient | undefined;
  initialPath?: string | undefined;
};

export function SnowblocksApp({ apiBaseUrl, apiClient, initialPath }: SnowblocksAppProps) {
  const [appState] = useState(() => {
    const resolvedBaseUrl = apiBaseUrl ?? resolveClientApiBaseUrl();
    const client = apiClient ?? createSnowblocksClient(resolvedBaseUrl);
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
