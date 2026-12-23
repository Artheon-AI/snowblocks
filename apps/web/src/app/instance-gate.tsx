import { HealthCheckError, uuid, type SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useEffect } from "react";

import { ResetPage } from "@/features/account/reset-password";
import { StatusPanel } from "@/components/status-panel";
import { AccountSettings } from "@/features/account/account-settings";
import { ApproveClient, type ClientRequest } from "@/features/instance/approve-client";
import { OtherConnections } from "@/features/connections/connections";
import { Replaced } from "@/features/connections/replaced";
import { BrowserSetup, BrowserSignIn } from "@/features/account/browser-sign-in";
import { ClaimForm } from "@/features/instance/claim-form";
import { onlyThisComputer } from "@/lib/address";
import { useDesktop } from "@/lib/desktop";
import { forget } from "@/sync/kept";
import { cookieHelp } from "@/lib/session-cookie";
import { Button } from "@/components/ui/button";
import { WorkspaceAccess, Unavailable } from "./workspace-gate";
import { useInstanceStatus } from "@/features/instance/queries";
import { forgetWork } from "@/sync/work";
import { SignIn } from "@/features/account/sign-in";
import { choice, Leave } from "@/components/landing";
import { JoinPage } from "@/features/join/join-page";

export type InstanceStatusScreenProps = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
  destination?: { instanceId: string; workspaceId: string };
  /** A native app waiting for approval of its own session. */
  request?: ClientRequest;
  /** Someone came to join a workspace, with the link in memory. */
  joining?: boolean;
  /** Someone forgot their password, or opened a link to set a new one. */
  resetting?: boolean;
  /** Someone came to create a workspace. */
  creating?: boolean;
};

function describeFailure(error: unknown, local: boolean): string {
  if (!(error instanceof HealthCheckError)) return "The health check failed unexpectedly.";
  if (!local) {
    if (error.kind === "network_error" || error.kind === "timeout")
      return "Could not reach this address. Check your connection, including any private network it needs, and that the computer running Snowblocks is awake. Then retry.";
    if (error.kind === "invalid_response")
      return "Something other than Snowblocks answered at this address. Check the address, then retry.";
    if (error.statusCode === 421)
      return "Snowblocks isn’t set up for this address. Ask the person who runs it for the right one.";
    if (error.statusCode && error.statusCode >= 502 && error.statusCode <= 504)
      return `This address answers, but Snowblocks behind it doesn’t (HTTP ${String(error.statusCode)}). Ask the person who runs it to check the server, then retry.`;
  }
  switch (error.kind) {
    case "network_error":
      return "Could not reach the server. Confirm it is running at this address, then retry.";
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

export function InstanceStatusScreen({
  apiBaseUrl,
  apiClient,
  destination,
  request,
  joining = false,
  resetting = false,
  creating = false,
}: InstanceStatusScreenProps) {
  const desktop = useDesktop();
  const local = onlyThisComputer(apiBaseUrl);
  const cache = useQueryClient();
  const { query, reset, changed, accept } = useInstanceStatus(apiBaseUrl, apiClient);
  const checking = query.isFetching || query.isPending;
  const ready = checking || query.isError ? null : query.data;
  // Who the instance says is here now. Nobody else's unfinished work stays.
  const known = !!ready && "instance_id" in ready;
  const instance = known ? ready.instance_id : undefined;
  const account = known && "account_id" in ready ? ready.account_id : undefined;
  useEffect(() => {
    if (instance)
      forgetWork(
        cache,
        ({ actor }) => actor.instance_id === instance && actor.account_id !== account,
      );
  }, [cache, instance, account]);
  useEffect(() => {
    if (instance) void forget((at) => at.instance_id === instance && at.account_id !== account);
  }, [instance, account]);
  const invalidDestination =
    destination &&
    ready &&
    ready.status !== "needs_attention" &&
    ready.status !== "starting" &&
    ready.status !== "replacement" &&
    (destination.instanceId !== ready.instance_id || !uuid.test(destination.workspaceId));
  const state = invalidDestination ? null : ready;
  const failed = !ready || ready.status === "needs_attention";

  const header = (
    <header className="flex items-center justify-between gap-2">
      <div className="min-w-0">
        <h1 id="status-title" className="type-title text-xl">
          Snowblocks
        </h1>
        <p className="font-mono text-xs break-all text-text-2">{apiBaseUrl}</p>
        {desktop && (
          <button type="button" className={choice} onClick={desktop.manage}>
            Connections
          </button>
        )}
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
  );
  if (
    request &&
    state &&
    "instance_id" in state &&
    state.status !== "replacement" &&
    state.instance_id !== request.instance
  )
    return (
      <StatusPanel header={header}>
        <div role="alert" className="flex flex-col gap-1">
          <h2 className="type-title text-lg">The app asked for a different instance</h2>
          <p className="text-text-2">
            Nothing was shared. Check the address in the Snowblocks app and sign in again from
            there.
          </p>
        </div>
      </StatusPanel>
    );
  if (
    joining &&
    state &&
    "instance_id" in state &&
    state.status !== "replacement" &&
    !("notice" in state && state.notice)
  ) {
    const { instance_id } = state;
    return (
      <JoinPage
        client={apiClient}
        instanceId={instance_id}
        person={
          "account_id" in state
            ? {
                actor: { instance_id, account_id: state.account_id },
                username: state.username,
              }
            : undefined
        }
        changed={changed}
        refresh={reset}
      />
    );
  }
  if (
    resetting &&
    state &&
    "instance_id" in state &&
    state.status !== "replacement" &&
    state.status !== "setup_required" &&
    !("notice" in state && state.notice)
  )
    return (
      <ResetPage
        client={apiClient}
        instanceId={state.instance_id}
        person={"account_id" in state ? state.username : undefined}
        changed={changed}
      />
    );
  if (state?.status === "signed_in" || state?.status === "resume_setup") {
    const actor = {
      instance_id: state.instance_id,
      account_id: state.account_id,
    };
    if (request)
      return (
        <ApproveClient
          {...{ actor, request }}
          client={apiClient}
          username={state.username}
          refresh={reset}
        />
      );
    return (
      <WorkspaceAccess
        key={state.instance_id + state.account_id + (destination?.workspaceId ?? "")}
        client={apiClient}
        actor={actor}
        username={state.username}
        firstSetup={state.status === "resume_setup"}
        workspaceId={destination?.workspaceId}
        creating={creating}
        refresh={reset}
        header={header}
        sessions={
          <AccountSettings
            client={apiClient}
            actor={actor}
            username={state.username}
            changed={() => {
              void forget(
                (at) => at.instance_id === actor.instance_id && at.account_id === actor.account_id,
              );
              changed();
            }}
            refresh={reset}
          />
        }
      />
    );
  }
  return (
    <StatusPanel header={header}>
      <div className="flex flex-col gap-2" role="status" aria-busy={checking}>
        {failed && (
          <p className="flex items-center gap-2 font-medium">
            <span
              aria-hidden="true"
              className={`size-1.5 rounded-full ${checking ? "bg-icon" : query.isError ? "bg-mark-red" : "bg-mark-green"}`}
            />
            {checking
              ? desktop || !local
                ? "Checking the instance"
                : "Checking local instance"
              : query.isError
                ? desktop || !local
                  ? "Instance unavailable"
                  : "Local instance unavailable"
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
            {describeFailure(query.error, local)}
          </p>
        ) : state?.status === "starting" ? (
          <p>Starting instance</p>
        ) : invalidDestination ? (
          <Unavailable />
        ) : state?.status === "replacement" ? (
          desktop ? (
            <Replaced desktop={desktop} instance={state.instance_id} />
          ) : (
            <div className="flex flex-col gap-3">
              <h2 className="type-title text-lg">This address now serves a different instance</h2>
              <p className="text-text-2">
                Check the new instance ID with the operator before continuing.
              </p>
              <code className="text-sm break-all">{state.instance_id}</code>
              <Button className="max-sm:h-11" onClick={() => accept(state.instance_id)}>
                Use this instance
              </Button>
            </div>
          )
        ) : state?.status === "claimed" || state?.status === "session_ended" ? (
          <div className="flex flex-col gap-1">
            {state.notice ? (
              <p role="alert" className="text-destructive">
                {state.notice}
              </p>
            ) : (
              <>
                <h2 className="type-title text-lg">
                  {creating
                    ? "Sign in to create a workspace"
                    : state.status === "claimed"
                      ? "Sign in"
                      : "Your session ended. Sign in again."}
                </h2>
                <p className="text-pretty text-text-2">
                  {creating
                    ? "Only the administrator of this instance can create one. To join your team, use the invitation link you were sent."
                    : state.status === "claimed"
                      ? "Use your account on this instance."
                      : "Someone signed out this device, or your password changed. If it wasn’t you, set a new password and look at Recent changes in Settings."}
                </p>
              </>
            )}
          </div>
        ) : state?.status === "setup_required" ? (
          <>
            <p className="flex items-center gap-2 font-medium">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-mark-green" />
              Ready for first setup
            </p>
            <p className="text-pretty text-text-2">
              {local
                ? "Only this computer can open this address, and only while it is on. For a team, run Snowblocks on a computer that is always on, at an HTTPS address everyone can open."
                : "Your team can use this address while the computer that runs Snowblocks is on. Keep it on."}
            </p>
          </>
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
      {failed && !checking && <OtherConnections />}
      {(state?.status === "claimed" || state?.status === "session_ended") &&
        (desktop ? (
          <BrowserSignIn
            key={state.instance_id}
            changed={() => changed("The app didn’t keep your session. Sign in again.")}
            refresh={reset}
          />
        ) : (
          <SignIn
            key={state.instance_id}
            start={creating}
            beside={!!request}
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
        ))}
      {state?.status === "setup_required" &&
        (desktop ? (
          <BrowserSetup />
        ) : (
          <ClaimForm
            key={state.instance_id}
            client={apiClient}
            instanceId={state.instance_id}
            refresh={(issued) =>
              changed(
                issued
                  ? `The administrator was created, but the browser didn’t keep your session. ${cookieHelp} Then sign in.`
                  : "This instance was already claimed. Sign in, or ask whoever set it up for an invitation.",
              )
            }
          />
        ))}
      {joining || request ? (
        joining && <Leave />
      ) : state?.status === "claimed" ||
        state?.status === "session_ended" ||
        state?.status === "setup_required" ? (
        <nav
          aria-label="Other ways to start"
          className="flex flex-col items-start border-t border-hair pt-3 text-text-2"
        >
          <Link to="/join" className={choice}>
            Join a workspace
          </Link>
          {/* Setting it up creates the first one. */}
          {state.status === "setup_required" ? null : creating ? (
            <Leave />
          ) : (
            <Link to="/create" className={choice}>
              Create a workspace
            </Link>
          )}
        </nav>
      ) : null}
    </StatusPanel>
  );
}
