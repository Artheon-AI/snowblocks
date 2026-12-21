import { createFileRoute, useLocation } from "@tanstack/react-router";

import { readClientRequest } from "@/components/approve-client";
import { InstanceStatusScreen } from "@/components/instance-status-screen";
import { StatusPanel } from "@/components/status-panel";

export const Route = createFileRoute("/authorize")({
  component: AuthorizeRoute,
});

const results = {
  connected: {
    title: "You’re signed in",
    text: "Return to the Snowblocks app. You can close this tab.",
  },
  cancelled: {
    title: "Sign-in cancelled",
    text: "The Snowblocks app was not signed in. You can close this tab.",
  },
  failed: {
    title: "The app could not finish signing in",
    text: "Return to the Snowblocks app and try again. You can close this tab.",
  },
  invalid: {
    title: "This sign-in link isn’t valid",
    text: "Return to the Snowblocks app and start signing in again.",
  },
};

function AuthorizeRoute() {
  const { apiBaseUrl, apiClient } = Route.useRouteContext();
  const search = useLocation({ select: (location) => location.searchStr });
  const result = new URLSearchParams(search).get("result");
  const request = readClientRequest(search);
  // Another site must not dress this approval up inside its own page.
  if (request && window.top === window.self)
    return <InstanceStatusScreen {...{ apiBaseUrl, apiClient, request }} />;
  const { title, text } =
    results[
      result === "connected" || result === "cancelled" || result === "failed" ? result : "invalid"
    ];
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1" role="status">
          <h1 id="status-title" className="type-title text-xl">
            {title}
          </h1>
          <p className="text-text-2">{text}</p>
        </header>
      }
    >
      {null}
    </StatusPanel>
  );
}
