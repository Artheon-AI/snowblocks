import {
  getHealth,
  getReadiness,
  HealthCheckError,
  type SnowblocksApiClient,
} from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";

import { ClaimForm } from "@/components/claim-form";
import { Button } from "@/components/ui/button";

export type InstanceStatusScreenProps = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
};

function describeFailure(error: unknown): string {
  if (!(error instanceof HealthCheckError)) return "The health check failed unexpectedly.";
  switch (error.kind) {
    case "network_error":
      return "Could not reach the local server. Confirm it is running at this address, then retry.";
    case "invalid_response":
      return "The response did not match the Snowblocks health contract. Check which service is listening on this port.";
    case "http_error":
      return `Health check failed (HTTP ${String(error.statusCode)}). Confirm the server is running and retry.`;
    case "timeout":
      return "The health check timed out. Check the server and retry.";
    case "aborted":
      return "The health check was interrupted. Retry to send a fresh request.";
  }
}

export function InstanceStatusScreen({ apiBaseUrl, apiClient }: InstanceStatusScreenProps) {
  const query = useQuery({
    queryKey: ["instance-status", apiBaseUrl],
    queryFn: async ({ signal }) => {
      const options = { client: apiClient, signal };
      await getHealth(options);
      return getReadiness(options).catch(() => null);
    },
    networkMode: "always",
  });
  const checking = query.isFetching || query.isPending;
  const state = checking || query.isError ? null : query.data;
  const failed = !state || state.status === "needs_attention";

  return (
    <main className="flex min-h-dvh bg-panel sm:bg-frame sm:p-(--inset)">
      <div className="flex min-w-0 flex-1 items-center justify-center px-4 py-6 sm:surface-panel sm:rounded-panel">
        <section
          className="flex w-full min-w-0 max-w-sm flex-col gap-4"
          aria-labelledby="status-title"
        >
          <header className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="type-title text-xl" id="status-title">
                Snowblocks
              </h1>
              <p className="font-mono text-xs break-all text-text-2">{apiBaseUrl}</p>
            </div>
            <Button
              type="button"
              className="max-sm:h-11"
              variant={failed ? "default" : "ghost"}
              onClick={() => void query.refetch()}
              disabled={checking}
              focusableWhenDisabled
            >
              <RefreshCw data-icon="inline-start" aria-hidden="true" />
              Retry
            </Button>
          </header>
          <div className="flex flex-col gap-2" role="status" aria-busy={checking}>
            {failed && (
              <p className="flex items-center gap-2 font-medium">
                <span
                  aria-hidden="true"
                  className={`size-1.5 rounded-full ${checking ? "bg-icon" : query.isError ? "bg-mark-red" : "bg-mark-green"}`}
                />
                {checking
                  ? "Checking local instance"
                  : query.isError
                    ? "Local instance unavailable"
                    : "Server reachable"}
              </p>
            )}
            {checking ? (
              <div
                aria-hidden="true"
                className="my-1 h-3 w-36 rounded-xs bg-secondary motion-safe:animate-pulse"
              />
            ) : query.isError ? (
              <p role="alert" className="text-destructive">
                {describeFailure(query.error)}
              </p>
            ) : state?.status === "resume_setup" ? (
              <div className="surface-card flex flex-col gap-2 rounded-xl p-4">
                <h2 className="type-title text-lg">Set up your first workspace</h2>
                <p className="wrap-anywhere text-text-2">
                  Signed in as <strong>{state.username}</strong>, the instance administrator.
                </p>
              </div>
            ) : state?.status === "claimed" ? (
              <div className="surface-card flex flex-col gap-2 rounded-xl p-4">
                <h2 className="type-title text-lg">Instance already claimed</h2>
                <p className="text-text-2">
                  Registration is closed. Contact the instance administrator for access.
                </p>
              </div>
            ) : state?.status === "setup_required" ? (
              <p className="flex items-center gap-2 font-medium">
                <span aria-hidden="true" className="size-1.5 rounded-full bg-mark-green" />
                Ready for first setup
              </p>
            ) : (
              <div role="alert" className="flex flex-col gap-1">
                <p className="flex items-center gap-2 font-medium">
                  <span aria-hidden="true" className="size-1.5 rounded-full bg-mark-amber" />
                  Instance needs operator attention
                </p>
                <p className="pl-3.5 text-text-2">
                  {query.data === null
                    ? "Could not verify readiness. Check the server version and retry."
                    : "Ask the operator to check PostgreSQL and restart the server. Then retry."}
                </p>
              </div>
            )}
          </div>
          {state?.status === "setup_required" &&
            (apiBaseUrl !== window.location.origin ? (
              <p>Open the web client in your browser to set up this instance.</p>
            ) : (
              <ClaimForm
                key={state.instance_id}
                client={apiClient}
                instanceId={state.instance_id}
                refresh={() => void query.refetch()}
              />
            ))}
        </section>
      </div>
    </main>
  );
}
