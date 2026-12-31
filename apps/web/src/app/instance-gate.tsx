import { uuid, type SnowblocksApiClient } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { RefreshCw } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { AnotherInstance } from "@/components/another-instance";
import { choice, Leave } from "@/components/landing";
import { forgetPictures } from "@/components/picture";
import { late, StatusPanel, Waiting } from "@/components/status-panel";
import { Button, buttonVariants } from "@/components/ui/button";
import { AccountSettings } from "@/features/account/account-settings";
import { ResetPage } from "@/features/account/reset-password";
import { SignIn } from "@/features/account/sign-in";
import { OtherConnections } from "@/features/connections/connections";
import { Replaced } from "@/features/connections/replaced";
import { TooOld } from "@/features/connections/too-old";
import { ApproveAgent } from "@/features/instance/approve-agent";
import { ApproveClient, type ClientRequest } from "@/features/instance/approve-client";
import { ApproveTerminal } from "@/features/instance/approve-terminal";
import { ClaimForm } from "@/features/instance/claim-form";
import { describeFailure } from "@/features/instance/failure-copy";
import { comesByItself, useInstanceStatus } from "@/features/instance/queries";
import { JoinPage } from "@/features/join/join-page";
import { useOwnLink } from "@/features/machine/own-link";
import { Unavailable } from "@/features/workspace/unavailable";
import { onlyThisComputer } from "@/lib/address";
import { inText, useDesktop, useInstanceHost } from "@/lib/desktop";
import { continueHere } from "@/lib/focus";
import { setups } from "@/lib/held-link";
import { isOwn } from "@/lib/machine";
import { notKept } from "@/lib/session-cookie";
import { cn } from "@/lib/utils";
import { forget } from "@/sync/kept";
import { forgetLeft } from "@/sync/records/writings";
import { forgetWork } from "@/sync/work";
import { WorkspaceGate } from "./workspace-gate";

export type InstanceGateProps = {
  apiBaseUrl: string;
  apiClient: SnowblocksApiClient;
  destination?: { instanceId: string; workspaceId: string };
  /** A native app waiting for approval of its own session. */
  request?: ClientRequest;
  /** The last part of the link that a terminal shows, waiting for approval as well. */
  terminal?: string;
  /** The last part of the link of an agent. */
  agent?: string;
  /** Someone came to join a workspace, with the link in memory. */
  joining?: boolean;
  /** Someone forgot their password, or opened a link to set a new one. */
  resetting?: boolean;
  /** Someone opened the link to set up a new instance. */
  settingUp?: boolean;
  /** Someone came to create a workspace. */
  creating?: boolean;
};

const setUpAlready =
  "Snowblocks is set up already. Sign in, or ask whoever did it for an invitation.";

/** Says that the next page is on its way. Until then nothing on screen does anything. */
function Opening({ children }: { children: string }) {
  const here = useRef<HTMLParagraphElement>(null);
  // The windows of the page they leave are not in it, but beside everything else. They stay
  // as they are, in case the person comes back.
  useLayoutEffect(() => {
    const windows = [...document.body.children].filter(
      (one) => !one.contains(here.current) && !one.hasAttribute("inert"),
    );
    for (const one of windows) one.setAttribute("inert", "");
    // A window hears Escape from anywhere on the page, and would close with what is in it.
    const hold = (event: KeyboardEvent) => {
      if (event.key === "Escape") event.stopPropagation();
    };
    window.addEventListener("keydown", hold, true);
    return () => {
      window.removeEventListener("keydown", hold, true);
      for (const one of windows) one.removeAttribute("inert");
    };
  }, []);
  return (
    <p
      ref={here}
      role="status"
      className={`fixed inset-x-0 bottom-6 z-50 mx-auto w-fit rounded-full border border-hair bg-popover px-3.5 py-1.5 text-text-2 shadow-(--sh-pop) ${late}`}
    >
      {children}
    </p>
  );
}

export function InstanceGate({
  apiBaseUrl,
  apiClient,
  destination,
  request,
  terminal,
  agent,
  joining = false,
  resetting = false,
  settingUp = false,
  creating = false,
}: InstanceGateProps) {
  const desktop = useDesktop();
  const instanceHost = useInstanceHost();
  const setup = setups.useHeld();
  const setupLink = setup === "broken" ? undefined : setup;
  const local = onlyThisComputer(apiBaseUrl);
  const cache = useQueryClient();
  const { query, reset, changed, accept, begun } = useInstanceStatus(apiBaseUrl, apiClient);
  // An instance that is starting or updated is asked again and again, and says so meanwhile.
  const checking = query.isPending || (query.isFetching && !comesByItself(query.data));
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
        // Whoever signs in again goes on with what they wrote. For anybody else it goes.
        account ? undefined : "signed out",
      );
  }, [cache, instance, account]);
  useEffect(() => {
    if (instance)
      void forget(
        (at) => at.instance_id === instance && at.account_id !== account,
        account ? undefined : "signed out",
      );
  }, [instance, account]);
  const invalidDestination =
    destination &&
    ready &&
    "instance_id" in ready &&
    ready.status !== "replacement" &&
    (destination.instanceId !== ready.instance_id || !uuid.test(destination.workspaceId));
  const state = invalidDestination ? null : ready;
  const old =
    state?.status === "client_too_old" || state?.status === "server_too_old"
      ? state.status
      : undefined;
  const failed = !ready || ready.status === "needs_attention" || !!old;
  const own = useOwnLink(state?.status === "setup_required" && !setup);
  /** Whether it failed the last time. The page then stays while it asks again. */
  const [troubled, setTroubled] = useState(false);
  if (!checking && troubled !== failed) setTroubled(failed);
  const signedIn =
    (state?.status === "signed_in" || state?.status === "resume_setup") && !joining && !resetting;
  const next = {
    account,
    id: `${instance} ${account} ${creating ? "create" : (destination?.workspaceId ?? "")}`,
    workspaceId: destination?.workspaceId,
    creating,
  };
  /** What is on screen until `next` can be drawn. Nothing of it outlives the account. */
  const [shown, setShown] = useState<typeof next>();
  if (shown && !(signedIn && shown.account === account)) setShown(undefined);
  // The key makes it the same one in every step, so that its text comes once and stays.
  const waiting = <Waiting key="waiting" />;

  // The app cannot reload a page, so it always has a way to look again.
  const retry = (failed || !!desktop) && (
    <Button
      type="button"
      className="max-sm:h-11"
      variant={old === "client_too_old" ? "outline" : failed ? "default" : "ghost"}
      onClick={reset}
      disabled={checking}
      focusableWhenDisabled
    >
      <RefreshCw data-icon="inline-start" aria-hidden="true" />
      Retry
    </Button>
  );
  const header = (
    <header className="flex min-h-8 items-center justify-between gap-2">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
        <h1 id="status-title" className="font-medium">
          Snowblocks
        </h1>
        {isOwn(apiBaseUrl) ? (
          <p className="text-text-2">This machine</p>
        ) : (
          <p className="font-mono text-xs break-all text-text-2">{apiBaseUrl}</p>
        )}
        {desktop && (
          <button type="button" className={`${choice} w-full`} onClick={desktop.manage}>
            Connections
          </button>
        )}
      </div>
      {retry}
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
      <StatusPanel above={header}>
        <div role="alert" className="flex flex-col gap-1">
          <h2 className="type-title text-lg">The app asked for a different instance</h2>
          <p className="text-text-2">
            Nothing was shared. Check the address in the app and sign in again from there.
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
                name: state.name,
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
  if (
    settingUp &&
    setupLink &&
    state &&
    "instance_id" in state &&
    state.status !== "replacement" &&
    state.instance_id !== setupLink.instance
  )
    return (
      <AnotherInstance
        page="/setup"
        link={setupLink}
        title="This setup link is for another Snowblocks"
        other={({ main, busy }) => (
          <Button
            variant={main ? "default" : "outline"}
            className="max-sm:h-11"
            disabled={busy}
            onClick={() => setups.hold(undefined)}
          >
            {state.status === "setup_required" ? "Set up this one with a code" : "Stay here"}
          </Button>
        )}
      />
    );
  if ((checking && !troubled) || own.coming) return <>{waiting}</>;
  if (state?.status === "signed_in" || state?.status === "resume_setup") {
    const actor = {
      instance_id: state.instance_id,
      account_id: state.account_id,
    };
    const loggedOut = () => {
      const isOwn = (at: typeof actor) =>
        at.instance_id === actor.instance_id && at.account_id === actor.account_id;
      // They were told what goes with it.
      forgetWork(cache, (one) => isOwn(one.actor));
      forgetLeft();
      void forget(isOwn);
      forgetPictures(cache);
      changed();
    };
    if (request)
      return (
        <ApproveClient
          {...{ actor, request }}
          client={apiClient}
          person={state}
          refresh={reset}
          loggedOut={loggedOut}
        />
      );
    const Approve = agent ? ApproveAgent : ApproveTerminal;
    const link = agent ?? terminal;
    if (link)
      return (
        <Approve
          actor={actor}
          key={actor.account_id}
          request={link}
          client={apiClient}
          person={state}
          refresh={reset}
          loggedOut={loggedOut}
        />
      );
    const leaving = shown && shown.id !== next.id ? shown : undefined;
    return (
      <>
        {!shown && waiting}
        {leaving && (
          <Opening key="opening">{next.workspaceId ? "Opening workspace…" : "Opening…"}</Opening>
        )}
        {(leaving ? [leaving, next] : [next]).map((page) => (
          // What someone does meanwhile is meant for the next one, so it does nothing here.
          <div key={page.id} className="contents" inert={page === leaving}>
            <WorkspaceGate
              client={apiClient}
              actor={actor}
              person={state}
              firstSetup={state.status === "resume_setup"}
              workspaceId={page.workspaceId}
              creating={page.creating}
              held={page.id !== shown?.id}
              ready={() => setShown(page)}
              begun={begun}
              refresh={reset}
              loggedOut={loggedOut}
              header={header}
              account={
                <AccountSettings
                  client={apiClient}
                  actor={actor}
                  username={state.username}
                  changed={loggedOut}
                  refresh={reset}
                />
              }
            />
          </div>
        ))}
      </>
    );
  }
  const notice =
    (state && "notice" in state && state.notice) || (settingUp && setup ? setUpAlready : undefined);
  const leaving = joining || (creating && state?.status !== "setup_required");
  return (
    <StatusPanel
      footer={
        !joining &&
        !creating &&
        !request &&
        !terminal &&
        !agent &&
        // Before the first account nobody can have been invited.
        (state?.status === "claimed" || state?.status === "session_ended") && (
          <Link to="/join" className={cn(buttonVariants({ variant: "ghost" }), "max-sm:h-11")}>
            Join or create a workspace
          </Link>
        )
      }
      above={
        <>
          {leaving && <Leave />}
          {(!leaving || failed || desktop) && header}
        </>
      }
    >
      <div className="flex flex-col gap-2" role="status" aria-busy={checking}>
        {failed && !old && (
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
        ) : old && desktop ? (
          <TooOld key={query.dataUpdatedAt} desktop={desktop} side={old} />
        ) : state?.status === "starting" ? (
          <p>Starting instance</p>
        ) : state?.status === "updating" ? (
          <p>Updating instance</p>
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
            <h2 ref={continueHere} tabIndex={-1} className="type-title text-xl outline-none">
              {creating
                ? "Sign in to create a workspace"
                : state.status === "claimed" || notice
                  ? "Sign in"
                  : "Your session ended. Sign in again."}
            </h2>
            {notice ? (
              <p role="alert" className="text-pretty text-destructive">
                {notice}
              </p>
            ) : creating ? (
              <p className="text-pretty text-text-2">Only an administrator can create one.</p>
            ) : (
              state.status === "session_ended" && (
                <p className="text-pretty text-text-2">
                  You were logged out on this device, or your password changed. If that wasn’t you,
                  set a new password.
                </p>
              )
            )}
          </div>
        ) : state?.status === "setup_required" ? (
          <div className="flex flex-col gap-1">
            <h2 ref={continueHere} tabIndex={-1} className="type-title text-xl outline-none">
              {setupLink ? "Create your account" : "Set up Snowblocks"}
            </h2>
            <p className="text-pretty wrap-anywhere text-text-2">
              {setupLink
                ? `On ${inText(instanceHost)}. You will be its administrator.`
                : "Create the first account. It will be the administrator."}
            </p>
            {setup === "broken" && (
              <p role="alert" className="text-pretty text-destructive">
                That setup link is incomplete. Open the whole link again, or enter a setup code.
              </p>
            )}
          </div>
        ) : (
          <div role="alert" className="flex flex-col gap-1">
            <p className="flex items-center gap-2 font-medium">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-mark-amber" />
              Snowblocks needs attention
            </p>
            <p className="pl-3.5 text-text-2">
              {query.data === null
                ? "The server answered with something unexpected. Ask your operator to check its version, then retry."
                : "Its database cannot be used. Ask your operator to read the log of the server, which says why, then retry."}
            </p>
          </div>
        )}
      </div>
      {failed && !checking && <OtherConnections />}
      {(state?.status === "claimed" || state?.status === "session_ended") && (
        <SignIn
          key={state.instance_id}
          beside={!!request || !!terminal || !!agent}
          client={apiClient}
          instanceId={state.instance_id}
          changed={(issued) =>
            changed(issued ? notKept() : "Something changed meanwhile. Sign in again.")
          }
        />
      )}
      {state?.status === "setup_required" && (
        <ClaimForm
          key={state.instance_id}
          client={apiClient}
          instanceId={state.instance_id}
          code={setupLink?.secret}
          renew={own.renew}
          refresh={(issued) => {
            setups.hold(undefined);
            changed(issued ? `Your account is ready. ${notKept()}` : setUpAlready);
          }}
        />
      )}
    </StatusPanel>
  );
}
