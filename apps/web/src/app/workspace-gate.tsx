import type { components } from "@snowblocks/api-client";
import { Navigate, useNavigate } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
} from "react";

import { Leave } from "@/components/landing";
import { later } from "@/components/later";
import type { Person } from "@/components/person";
import { PictureSource } from "@/components/picture";
import { StatusPanel, Waiting, WindowBar } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { AccountWindow } from "@/features/account/account-window";
import { Accounts } from "@/features/account/accounts";
import { SignedInAs } from "@/features/account/signed-in-as";
import { AddressSettings } from "@/features/address/address-settings";
import { ConnectedAgents } from "@/features/agents/agent-settings";
import { OtherConnections } from "@/features/connections/connections";
import { MachineSettings } from "@/features/machine/machine-settings";
import { resume } from "@/features/tabs/storage";
import { Ownership } from "@/features/team/ownership";
import type { Departed, Departing } from "@/features/team/ownership-parts";
import { TeamSettings } from "@/features/team/team-settings";
import { VersionSettings } from "@/features/version/version-settings";
import { AccessEnded, type Departure } from "@/features/workspace/access-ended";
import { CreateWorkspace } from "@/features/workspace/create-workspace";
import { useAccess } from "@/features/workspace/queries";
import type { AccessProps } from "@/features/workspace/types";
import { Unavailable } from "@/features/workspace/unavailable";
import { privateRequest } from "@/lib/api";
import { readId } from "@/lib/browser-id";
import { continueHere } from "@/lib/focus";
import { knownRefusal } from "@/lib/refusal";
import { useWhileShown } from "@/lib/while-shown";
import { allLeft, watchLeft } from "@/sync/records/writings";

type StationModule = typeof import("@/features/shell/station");
let loaded: StationModule | undefined;
const loadStation = async () => (loaded = await import("@/features/shell/station"));
const LazyStation = lazy(loadStation);
/** It has the only copy of what they wrote, so a lost connection may not take the page down. */
const LeftNotes = later<Record<"instance_id" | "account_id" | "workspace_id", string>>(
  "notes that were not saved",
  async () => (await import("@/features/shell/left-notes")).default,
);
/**
 * `lazy` shows the fallback even for code that is already here, and React then leaves
 * that on the screen for 300 ms.
 */
function Station(props: ComponentProps<StationModule["default"]>) {
  const [Loaded] = useState(() => loaded?.default);
  return Loaded ? <Loaded {...props} /> : <LazyStation {...props} />;
}

type Workspace = components["schemas"]["Workspace"];

export function WorkspaceGate({
  actor,
  client,
  workspaceId,
  firstSetup,
  begun,
  refresh: check,
  person: signedIn,
  loggedOut,
  header,
  account,
  creating: asked,
  held,
  ready,
}: AccessProps & {
  /** Who signed in, as they were called then. */
  person: Person;
  /** Call once there is a workspace, because the next one is not the first. */
  begun: () => void;
  /** They ended the session of this browser or app. */
  loggedOut: () => void;
  header: ReactNode;
  /** Everything about the account itself. */
  account: ReactNode;
  /** Whether they came here for a new workspace. */
  creating: boolean;
  /** Something else is on screen until this says that it is ready. */
  held: boolean;
  ready: () => void;
}) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(asked);
  const whileShown = useWhileShown();
  const [departure, setDeparture] = useState<Departure>();
  /** Asking again after a lost answer repeats the same request. */
  const departing = useRef<{
    act: Departing;
    name: string;
    membership_id: string;
    operation_id: string;
  }>(undefined);
  const [asking, setAsking] = useState(false);
  // It takes a while on a slow connection, and is needed whatever the answers are.
  const [tried, setTried] = useState(!!loaded);
  useEffect(() => {
    void loadStation()
      .catch(() => {})
      .finally(() => setTried(true));
  }, []);
  const { access, device, refresh, lose, reached, startOver, putAway } = useAccess({
    client,
    actor,
    workspaceId,
    signedOut: check,
  });
  /**
   * Leave or delete the workspace. This page usually hears that its access ended before
   * the answer comes, and the workspace is then gone from the screen. So the request
   * belongs to this component, and is repeated once when nobody answers.
   */
  async function depart(act: Departing, { name, membership_id }: Workspace) {
    if (departing.current?.act !== act)
      departing.current = {
        act,
        name,
        membership_id,
        operation_id: crypto.randomUUID(),
      };
    const request = departing.current;
    setDeparture({ act, name, state: "asking" });
    let answer = await ask(request);
    if (answer === "unknown") {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      answer = await ask(request);
    }
    heard(request, answer);
    // Whether they still have access says what to tell them.
    if (answer === "unknown") whileShown(() => void access.refetch());
    return answer;
  }
  async function ask({
    act,
    membership_id,
    operation_id,
  }: NonNullable<typeof departing.current>): Promise<Departed> {
    const options = {
      ...privateRequest,
      // A large workspace takes a while, and giving up early would undo it.
      signal: AbortSignal.timeout(act === "delete" ? 65000 : 15000),
      params: { path: { workspace_id: workspaceId! } },
      body: {
        workspace: { actor, workspace_id: workspaceId!, membership_id },
        operation_id,
      },
    };
    try {
      const answer = await (act === "leave"
        ? client.POST("/api/workspaces/{workspace_id}/leave", options)
        : client.POST("/api/workspaces/{workspace_id}/delete", options));
      if (answer.response.status === 204) return "done";
      if (answer.response.status === 401) return "signed_out";
      if (knownRefusal(answer)) return "refused";
    } catch {
      // Nobody answered. It may be done.
    }
    return "unknown";
  }
  /** Say what became of it, unless they went on since, with a membership that is new. */
  function heard(request: typeof departing.current, answer: Departed) {
    if (!request || departing.current !== request) return;
    if (answer !== "unknown") departing.current = undefined;
    const { act, name } = request;
    whileShown(() => {
      setDeparture(
        answer === "done" || answer === "unknown" ? { act, name, state: answer } : undefined,
      );
      if (answer === "done") lose();
      else if (answer === "signed_out") refresh();
      else if (answer === "refused") void access.refetch();
    });
  }
  /** Repeat a request that nobody confirmed, once the access it was about is gone. */
  async function confirmDeparture() {
    const request = departing.current;
    if (!request || asking) return;
    setAsking(true);
    const answer = await ask(request);
    setAsking(false);
    heard(request, answer);
  }
  const hasLeft = useSyncExternalStore(watchLeft, () =>
    allLeft().some((one) => one.workspace_id === workspaceId),
  );
  const { dataUpdatedAt } = access;
  const onAccess = useEffectEvent(() => {
    if (departure?.state === "unknown" && access.data?.denied) void confirmDeparture();
  });
  // The instance has just answered, so it may answer this too.
  useEffect(() => onAccess(), [dataUpdatedAt]);
  function enter(workspace: Workspace) {
    void navigate({
      to: "/instances/$instanceId/workspaces/$workspaceId",
      params: {
        instanceId: actor.instance_id,
        workspaceId: workspace.workspace_id,
      },
      ...resume(actor, workspace),
    });
  }
  /** Whoever creates a workspace is its Owner, and starts with what it needs. */
  function begin(workspace: Workspace) {
    void navigate({
      to: "/instances/$instanceId/workspaces/$workspaceId",
      params: {
        instanceId: actor.instance_id,
        workspaceId: workspace.workspace_id,
      },
      search: { page: "start" },
      state: { arrived: true },
      // Going back must not return to a form that is done.
      replace: asked,
    });
  }
  const person = access.data?.person ?? signedIn;
  /** The accounts here, for whoever helps people who are locked out. */
  const helping = { client, actor, username: person.username, signedOut: refresh };
  /** A page without a workspace. The rest of the account is one click away. */
  function landing(content: ReactNode, { back = false, settings = true } = {}) {
    const helps = access.data?.can_create && !access.data.workspaces.length;
    return (
      <PictureSource value={{ client, actor }}>
        <StatusPanel
          above={back ? <Leave /> : header}
          footer={
            <SignedInAs {...{ client, actor, person }} changed={loggedOut}>
              {settings && (
                <AccountWindow>
                  {account}
                  <ConnectedAgents {...helping} />
                  {helps && <Accounts {...helping} landing recheck={() => void access.refetch()} />}
                </AccountWindow>
              )}
            </SignedInAs>
          }
        >
          {content}
        </StatusPanel>
      </PictureSource>
    );
  }
  const lastKey = `snowblocks:last:${actor.instance_id}:${actor.account_id}`;
  const last = readId("localStorage", lastKey);
  const known = access.data?.workspaces ?? [];
  /** Where to go on from an address that names no workspace. */
  const target =
    workspaceId || creating ? undefined : (known.find((w) => w.workspace_id === last) ?? known[0]);
  const drawable = !access.isPending && !target && (tried || !access.data?.current);
  const onDrawable = useEffectEvent(ready);
  useLayoutEffect(() => {
    if (held && drawable) onDrawable();
  }, [held, drawable]);
  const first = firstSetup && !held && !!access.data?.current;
  useEffect(() => {
    if (first) begun();
  }, [first, begun]);
  if (held || access.isPending || target)
    return (
      <>
        {!held && <Waiting />}
        {target && (
          <Navigate
            replace
            {...resume(actor, target)}
            to="/instances/$instanceId/workspaces/$workspaceId"
            params={{
              instanceId: actor.instance_id,
              workspaceId: target.workspace_id,
            }}
          />
        )}
      </>
    );
  // An open workspace stays during an interruption and says that it may be out of
  // date. Access that ended stays ended. Without either there is nothing to show.
  if (access.isError && !access.data?.denied && !access.data?.current)
    return (
      <main className="flex min-h-dvh flex-col bg-frame p-(--inset)">
        <WindowBar />
        <section className="surface-panel flex min-w-0 flex-1 items-center justify-center rounded-panel px-5">
          <div className="flex max-w-sm flex-col items-center gap-3 text-center">
            <h1 className="type-title text-xl">Connection lost</h1>
            <p role="alert" className="text-text-2">
              Check your connection and try again.
            </p>
            <Button className="max-sm:h-11" onClick={check}>
              Retry
            </Button>
            <OtherConnections />
          </div>
        </section>
      </main>
    );
  const { current, workspaces, can_create, denied } = access.data;
  if (denied === "unavailable") return landing(<Unavailable />);
  const joinOne = (
    <Button
      variant={can_create ? "outline" : "default"}
      className="max-sm:h-11"
      onClick={() => void navigate({ to: "/join" })}
    >
      Join a workspace
    </Button>
  );
  const starts = (
    <>
      {can_create && (
        <Button className="max-sm:h-11" onClick={() => setCreating(true)}>
          New workspace
        </Button>
      )}
      {joinOne}
    </>
  );
  if (denied && !(creating && can_create))
    return landing(
      <AccessEnded
        departure={departure}
        asking={asking}
        ask={() => void confirmDeparture()}
        workspaces={workspaces}
        unsaved={workspaceId && hasLeft && <LeftNotes {...actor} workspace_id={workspaceId} />}
        open={(workspace) => {
          if (workspace.workspace_id !== workspaceId) return enter(workspace);
          startOver();
          departing.current = undefined;
          setDeparture(undefined);
          // The address still names the page that the membership before was on.
          void navigate({ to: ".", search: {}, state: {}, replace: true });
          void access.refetch();
        }}
      >
        {starts}
      </AccessEnded>,
    );
  const setup = firstSetup && workspaces.length === 0;
  if (current && !creating) {
    const people = {
      ...{
        client,
        actor,
        workspace: current,
        signedOut: refresh,
      },
      recheck: () => void access.refetch(),
    };
    return (
      <Suspense fallback={<Waiting />}>
        <PictureSource value={{ client, actor }}>
          <Station
            {...{
              client,
              actor,
              person: { ...person, photo: access.data.photo ?? null },
              current,
              workspaces,
              enter,
              lastKey,
              loggedOut,
            }}
            sessions={account}
            device={device}
            signedOut={refresh}
            denied={lose}
            unchecked={access.isError}
            reached={reached}
            canCreate={can_create}
            join={() => void navigate({ to: "/join" })}
            create={() => {
              putAway();
              setCreating(true);
            }}
            refresh={() => void access.refetch()}
            instance={
              <>
                <AddressSettings {...helping} admin={can_create} recheck={people.recheck} />
                {can_create && <VersionSettings {...helping} recheck={people.recheck} />}
                {can_create && <Accounts {...helping} recheck={people.recheck} />}
                {can_create && <MachineSettings />}
              </>
            }
            team={(workspace) => (
              <>
                <TeamSettings {...people} workspace={workspace} />
                <Ownership
                  {...people}
                  workspace={workspace}
                  depart={(act) => depart(act, workspace)}
                />
              </>
            )}
          />
        </PictureSource>
      </Suspense>
    );
  }
  if (can_create && (creating || setup)) {
    return landing(
      <CreateWorkspace
        actor={actor}
        client={client}
        firstSetup={setup}
        enter={begin}
        refresh={check}
        cancel={() => (asked ? void navigate({ to: "/" }) : setCreating(false))}
      />,
      { settings: !setup },
    );
  }
  if (asked)
    return landing(
      <section className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 ref={continueHere} tabIndex={-1} className="type-title text-xl outline-none">
            You can’t create a workspace here
          </h2>
          <p className="text-pretty text-text-2">
            Only an administrator can. Ask them for one, or join your team with an invitation link.
          </p>
        </div>
        {joinOne}
      </section>,
      { back: true },
    );
  return landing(
    <section className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2 ref={continueHere} tabIndex={-1} className="type-title text-xl outline-none">
          No workspaces yet
        </h2>
        {!can_create && (
          <p className="text-pretty text-text-2">
            Ask someone on your team for an invitation link, then join with it here.
          </p>
        )}
      </div>
      {starts}
    </section>,
  );
}
