import { createClientWith, type SnowblocksApiClient } from "@snowblocks/api-client";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRouter,
  RouterProvider,
  type AnyRouter,
  type RouterHistory,
} from "@tanstack/react-router";
import { useState } from "react";

import { AskBeforeClosing } from "@/features/connections/ask-before-closing";
import { DesktopApp } from "@/features/connections/desktop-app";
import { BeingUpdated } from "@/features/instance/being-updated";
import { desktopPlatform, type Session } from "@/lib/desktop";
import { newCache } from "@/lib/query-cache";
import { watchUpdates } from "@/lib/updating";
import { routeTree } from "@/routeTree.gen";
import { AskBeforeLeaving } from "@/sync/losing";

export type SnowblocksAppProps = {
  apiBaseUrl?: string | undefined;
  apiClient?: SnowblocksApiClient | undefined;
  initialPath?: string | undefined;
};

export function SnowblocksApp(props: SnowblocksAppProps) {
  if (desktopPlatform())
    return (
      <>
        <DesktopApp start={start} show={show} />
        <AskBeforeClosing />
      </>
    );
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

const show = (router: AnyRouter, { client, cache }: Session) => (
  <QueryClientProvider client={cache}>
    <RouterProvider router={router} />
    <BeingUpdated client={client} />
    <AskBeforeLeaving />
  </QueryClientProvider>
);

function InstanceApp({ apiBaseUrl, apiClient, initialPath }: SnowblocksAppProps) {
  const [{ router, session }] = useState(() => {
    const address = apiBaseUrl ?? window.location.origin;
    // The page already came from this address, so no other check applies.
    const client = watchUpdates(
      apiClient ?? createClientWith(address, (request) => fetch(request)),
    );
    const history =
      initialPath === undefined
        ? undefined
        : createMemoryHistory({ initialEntries: [initialPath] });
    return { session: { client, cache: newCache() }, router: start(address, client, history) };
  });
  return show(router, session);
}
