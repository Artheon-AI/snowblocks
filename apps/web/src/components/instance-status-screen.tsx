import {
  getHealth,
  getReadiness,
  HealthCheckError,
  uuid,
  type SnowblocksApiClient,
  type Readiness,
} from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";

import { SessionSettings, SignIn } from "@/components/account";
import { ClaimForm } from "@/components/claim-form";
import { cookieHelp } from "@/lib/session-cookie";
import { Button } from "@/components/ui/button";
import { WorkspaceAccess, Unavailable } from "@/components/workspace-access";

export type InstanceStatusScreenProps = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
  destination?: { instanceId: string; workspaceId: string };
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

const connectionKey = "snowblocks:instance";

function rememberedInstance() {
  try {
    return localStorage.getItem(connectionKey);
  } catch {
    return null;
  }
}

export function InstanceStatusScreen({
  apiBaseUrl,
  apiClient,
  destination,
}: InstanceStatusScreenProps) {
  const accountChannel = useRef<BroadcastChannel | null>(null);
  const cache = useQueryClient();
  const reset = useCallback(() => {
    void cache.resetQueries({ queryKey: ["instance-status", apiBaseUrl] });
  }, [cache, apiBaseUrl]);
  useEffect(() => {
    if (apiBaseUrl !== window.location.origin) return;
    const channel = new BroadcastChannel("snowblocks:account");
    accountChannel.current = channel;
    channel.onmessage = reset;
    function restored(event: PageTransitionEvent) {
      if (event.persisted) reset();
    }
    window.addEventListener("pageshow", restored);
    return () => {
      accountChannel.current = null;
      channel.close();
      window.removeEventListener("pageshow", restored);
    };
  }, [reset, apiBaseUrl]);

  const expectedSession = useRef<string | undefined>(undefined);
  function changed(message?: string) {
    expectedSession.current = message;
    accountChannel.current?.postMessage("refresh");
    reset();
  }
  const confirmed = useRef<string | null>(null);
  function confirmInstance(id: string) {
    confirmed.current = id;
    try {
      localStorage.setItem(connectionKey, id);
    } catch {
      /* Keep the confirmation for this page when storage is disabled. */
    }
  }

  const query = useQuery<
    (Readiness & { notice?: string }) | { status: "replacement"; instance_id: string } | null
  >({
    gcTime: 0,
    refetchInterval: (query) => (query.state.data?.status === "starting" ? 500 : false),
    queryKey: ["instance-status", apiBaseUrl],
    queryFn: async ({ signal }) => {
      const options = { client: apiClient, signal };
      await getHealth(options);
      const result = await getReadiness(options).catch(() => null);
      if (
        !signal.aborted &&
        apiBaseUrl === window.location.origin &&
        result &&
        "instance_id" in result
      ) {
        confirmed.current ??= rememberedInstance();
        if (!confirmed.current) confirmInstance(result.instance_id);
        if (confirmed.current !== result.instance_id)
          return { status: "replacement", instance_id: result.instance_id };
        const notice = expectedSession.current;
        expectedSession.current = undefined;
        if (notice && (result.status === "claimed" || result.status === "session_ended"))
          return { ...result, notice };
      }
      return result;
    },
    networkMode: "always",
  });
  const checking = query.isFetching || query.isPending;
  const ready = checking || query.isError ? null : query.data;
  const invalidDestination =
    destination &&
    ready &&
    ready.status !== "needs_attention" &&
    ready.status !== "starting" &&
    (destination.instanceId !== ready.instance_id || !uuid.test(destination.workspaceId));
  const state = invalidDestination ? null : ready;
  const failed = !ready || ready.status === "needs_attention";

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
              onClick={reset}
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
            ) : state?.status === "starting" ? (
              <p>Starting instance</p>
            ) : invalidDestination ? (
              <Unavailable />
            ) : state?.status === "replacement" ? (
              <div className="flex flex-col gap-3">
                <h2 className="type-title text-lg">This address now serves a different instance</h2>
                <p className="text-text-2">
                  Check the new instance ID with the operator before continuing.
                </p>
                <code className="text-sm break-all">{state.instance_id}</code>
                <Button
                  className="max-sm:h-11"
                  onClick={() => {
                    confirmInstance(state.instance_id);
                    reset();
                  }}
                >
                  Use this instance
                </Button>
              </div>
            ) : state?.status === "resume_setup" || state?.status === "signed_in" ? (
              <div className="flex flex-col gap-1">
                <p className="wrap-anywhere text-text-2">
                  Signed in as <strong>{state.username}</strong>
                  {state.status === "resume_setup" ? ", the instance administrator." : "."}
                </p>
              </div>
            ) : state?.status === "claimed" || state?.status === "session_ended" ? (
              <div className="flex flex-col gap-1">
                {state.notice ? (
                  <p role="alert" className="text-destructive">
                    {state.notice}
                  </p>
                ) : (
                  <>
                    <h2 className="type-title text-lg">
                      {state.status === "claimed"
                        ? "Instance already claimed"
                        : "Your session ended. Sign in again."}
                    </h2>
                    <p className="text-text-2">
                      Use your account on this instance. Contact the operator if you need help
                      signing in.
                    </p>
                  </>
                )}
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
          {(state?.status === "signed_in" || state?.status === "resume_setup") &&
            apiBaseUrl === window.location.origin && (
              <>
                <WorkspaceAccess
                  key={state.instance_id + state.account_id + (destination?.workspaceId ?? "")}
                  client={apiClient}
                  actor={{ instance_id: state.instance_id, account_id: state.account_id }}
                  firstSetup={state.status === "resume_setup"}
                  workspaceId={destination?.workspaceId}
                  refresh={reset}
                />
                <SessionSettings
                  key={state.instance_id + state.account_id}
                  client={apiClient}
                  actor={{ instance_id: state.instance_id, account_id: state.account_id }}
                  changed={changed}
                  refresh={reset}
                />
              </>
            )}
          {(state?.status === "claimed" || state?.status === "session_ended") &&
            (apiBaseUrl === window.location.origin ? (
              <SignIn
                key={state.instance_id}
                client={apiClient}
                instanceId={state.instance_id}
                changed={(issued) =>
                  changed(
                    issued
                      ? `The browser didn’t keep your session. ${cookieHelp}`
                      : "Access changed. Sign in again.",
                  )
                }
              />
            ) : (
              <p>Open the web client in your browser to sign in.</p>
            ))}
          {state?.status === "setup_required" &&
            (apiBaseUrl !== window.location.origin ? (
              <p>Open the web client in your browser to set up this instance.</p>
            ) : (
              <ClaimForm
                key={state.instance_id}
                client={apiClient}
                instanceId={state.instance_id}
                refresh={(issued) =>
                  changed(
                    issued
                      ? `The administrator was created, but the browser didn’t keep your session. ${cookieHelp} Then sign in.`
                      : undefined,
                  )
                }
              />
            ))}
        </section>
      </div>
    </main>
  );
}
