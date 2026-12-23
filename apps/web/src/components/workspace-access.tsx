import { Input } from "@base-ui/react/input";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type SubmitEvent,
} from "react";

import { OtherConnections } from "@/components/desktop/connections";
import { Leave } from "@/components/join-invitation";
import { StatusPanel, WindowBar } from "@/components/status-panel";
import { forgetPlaces, recentPlaces, resume } from "@/components/station/navigation";
import { forgetWork } from "@/components/station/pending";
import { askAhead, resume as resumeList, type Reopened } from "@/components/station/reopen";
import { privateRequest } from "@/components/account";
import { Ownership, type Departed, type Departing } from "@/components/ownership";
import { Accounts } from "@/components/accounts";
import { TeamSettings } from "@/components/team-settings";
import { readId, saveId } from "@/lib/browser-id";
import { forget, lookUp } from "@/lib/kept";
import { continueHere } from "@/lib/focus";
import { knownRefusal } from "@/lib/refusal";
import { useOpenForm } from "@/lib/unsaved";
import { useWhileShown } from "@/lib/while-shown";
import { Button } from "@/components/ui/button";

type StationModule = typeof import("@/components/station/station");
let loaded: StationModule | undefined;
const loadStation = async () => (loaded = await import("@/components/station/station"));
const LazyStation = lazy(loadStation);
/**
 * `lazy` shows the fallback even for code that is already here, and React then leaves
 * that on the screen for 300 ms.
 */
function Station(props: ComponentProps<StationModule["default"]>) {
  const [Loaded] = useState(() => loaded?.default);
  return Loaded ? <Loaded {...props} /> : <LazyStation {...props} />;
}

type Workspace = components["schemas"]["Workspace"];
type Access = components["schemas"]["Directory"] & {
  current?: Workspace;
  /** "ended" once this page has shown the workspace, otherwise "unavailable". */
  denied?: "ended" | "unavailable";
};
type AccessProps = {
  actor: components["schemas"]["AccountContext"];
  client: SnowblocksApiClient;
  workspaceId: string | undefined;
  firstSetup: boolean;
  refresh: () => void;
};

export function Unavailable() {
  return (
    <div role="alert">
      <h2 ref={continueHere} tabIndex={-1} className="type-title text-lg outline-none">
        Workspace unavailable
      </h2>
      <Link to="/" className="inline-flex min-h-11 items-center underline">
        Return to this instance
      </Link>
    </div>
  );
}

/** What this person does to their own access. It can end before the instance says why. */
type Departure = {
  act: Departing;
  name: string;
  /** "unknown" once nobody answered twice. It is probably done. */
  state: "asking" | "unknown" | "done";
};

/**
 * Names no workspace this account has lost, except one that this person just left or
 * deleted here. A new membership is listed like any other.
 */
function AccessEnded({
  departure,
  asking,
  ask,
  workspaces,
  open,
  children,
}: {
  departure: Departure | undefined;
  /** Ask once more about a departure that nobody confirmed. */
  asking: boolean;
  ask: () => void;
  workspaces: Workspace[];
  open: (workspace: Workspace) => void;
  /** What someone without any workspace can do. */
  children: ReactNode;
}) {
  const leaving = departure?.act === "leave";
  const [title, text] = !departure
    ? [
        "Your access to this workspace ended",
        "You are no longer a member, or the workspace was deleted.",
      ]
    : departure.state === "asking"
      ? [`${leaving ? "Leaving" : "Deleting"} ${departure.name}…`, "Waiting for confirmation."]
      : departure.state === "unknown"
        ? [
            `Could not confirm that ${leaving ? `you left ${departure.name}` : `${departure.name} was deleted`}`,
            "Your access to it ended, but the answer to your request got lost. This page asks again now and then.",
          ]
        : leaving
          ? [`You left ${departure.name}`, "To come back, you need a new invitation."]
          : [`${departure.name} was deleted`, "Nobody can open it any more."];
  const next = workspaces.length
    ? " Your account still works. Open one of your workspaces to continue."
    : departure
      ? " Your account still works."
      : " Your account still works. Ask the Owner or an Admin if you need this workspace again.";
  return (
    <section className="flex flex-col gap-3">
      <div role="alert" className="flex flex-col gap-1">
        <h2
          // Another one for each title, so that it takes over from a button that goes away.
          key={title}
          ref={continueHere}
          tabIndex={-1}
          className="type-title text-lg wrap-anywhere outline-none"
        >
          {title}
        </h2>
        <p className="text-pretty text-text-2">
          {text}
          {departure?.state !== "asking" && next}
        </p>
      </div>
      {departure?.state === "unknown" && (
        <Button
          variant="outline"
          className="self-start max-sm:h-11"
          disabled={asking}
          focusableWhenDisabled
          onClick={ask}
        >
          {asking ? "Asking…" : "Ask again"}
        </Button>
      )}
      {workspaces.map((workspace) => (
        <Button
          key={workspace.workspace_id}
          variant="outline"
          className="justify-start max-sm:h-11"
          onClick={() => open(workspace)}
        >
          <span className="truncate">Open {workspace.name}</span>
          <span className="ml-auto font-normal text-text-2 capitalize">{workspace.role}</span>
        </Button>
      ))}
      {!workspaces.length && children}
    </section>
  );
}

export function WorkspaceAccess({
  actor,
  client,
  workspaceId,
  firstSetup,
  refresh: check,
  username,
  header,
  sessions,
  creating: asked,
}: AccessProps & {
  username: string;
  header: ReactNode;
  sessions: ReactNode;
  /** Whether they came here for a new workspace. */
  creating: boolean;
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
  const opened = useRef<string>(undefined);
  const cache = useQueryClient();
  /** This device's copy of the workspace, looked up once for each time it is opened. */
  const lookingUp = useRef<ReturnType<typeof lookUp>>(undefined);
  const device = useRef<Reopened>({});
  const { instance_id, account_id } = actor;
  /** IDs are only unique within one instance, and a browser can know several. */
  const isOwn = (at: typeof actor) =>
    at.instance_id === instance_id && at.account_id === account_id;
  function forgetWorkspace() {
    lookingUp.current = undefined;
    device.current = {};
    void forget((at) => isOwn(at) && at.workspace_id === workspaceId);
  }
  /** The session ended, as the instance says. */
  function refresh() {
    device.current = {};
    void forget(isOwn);
    check();
  }
  // It takes a while on a slow connection, and is needed whatever the answers are.
  useEffect(() => void loadStation().catch(() => {}), []);
  const queryKey = ["workspaces", actor, workspaceId];
  const access = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchOnReconnect: "always",
    refetchInterval: 30000,
    queryFn: async ({ signal }): Promise<Access> => {
      const options = {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      };
      const open = (membership_id: string) =>
        client.POST("/api/workspaces/{workspace_id}/open", {
          ...options,
          params: { path: { workspace_id: workspaceId! } },
          body: { actor, workspace_id: workspaceId!, membership_id },
        });
      const opening = !opened.current;
      if (opening && workspaceId) lookingUp.current ??= lookUp(actor, workspaceId);
      // While the memberships are read, ask about the one this device remembers.
      const remembered = askAhead(lookingUp.current, opening, (kept) => {
        const { membership_id } = kept;
        const access = open(membership_id);
        // Whoever waits for it hears of it. Nobody may.
        access.catch(() => {});
        const context = { actor, workspace_id: workspaceId!, membership_id };
        const { signal } = options;
        return {
          access,
          // Before the instance is asked which of them are left.
          recent: recentPlaces(actor, context),
          list: resumeList({ client, cache, signal }, context, kept),
        };
      });
      const { data, response } = await client.POST("/api/workspaces", {
        ...options,
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) refresh();
      if (!data) throw new Error("Cannot verify memberships");
      const { can_create, workspaces } = data;
      if (workspaceId === undefined) return { can_create, workspaces };
      const found = workspaces.find((w) => w.workspace_id === workspaceId);
      const denied = (others: Workspace[]): Access => {
        forgetWorkspace();
        return {
          can_create,
          workspaces: others,
          denied: opened.current ? "ended" : "unavailable",
        };
      };
      // This page keeps the membership it opened with. Rejoining starts another
      // one, which the person opens themselves.
      if (!found || (opened.current && opened.current !== found.membership_id))
        return denied(workspaces);
      const { membership_id } = found;
      // Whoever gets a permit to keep anything asks for access after that.
      const { kept, keeper, asked } = await remembered();
      if (kept && kept.membership_id !== membership_id) keeper?.renew();
      const ahead = kept?.membership_id === membership_id ? asked : undefined;
      const result = await (ahead?.access ?? open(membership_id));
      if (result.response.status === 401 && !signal.aborted) refresh();
      if (result.response.status === 403) return denied(workspaces.filter((w) => w !== found));
      const current = result.data;
      if (
        !current ||
        current.workspace_id !== workspaceId ||
        current.membership_id !== membership_id
      )
        throw new Error("Cannot verify workspace");
      const list = await ahead?.list();
      signal.throwIfAborted();
      if (list === "outdated") keeper?.renew();
      else if (list) {
        list.accept();
        device.current.first = list.first;
        device.current.recent = ahead?.recent;
      }
      device.current.keeper = keeper;
      opened.current = membership_id;
      return { can_create, workspaces, current };
    },
  });
  const memberships = access.data?.workspaces;
  // What someone typed goes with their access, in this workspace and any other.
  useEffect(() => {
    if (memberships)
      forgetWork(
        cache,
        (ended) =>
          ended.actor.instance_id === instance_id &&
          !memberships.some((w) => w.membership_id === ended.membership_id),
      );
  }, [cache, instance_id, memberships]);
  useEffect(() => {
    if (!memberships) return;
    forgetPlaces({ instance_id, account_id }, memberships);
    void forget(
      (at, membership_id) =>
        at.instance_id === instance_id &&
        at.account_id === account_id &&
        !memberships.some(
          (w) =>
            w.workspace_id === at.workspace_id &&
            (!membership_id || w.membership_id === membership_id),
        ),
    );
  }, [instance_id, account_id, memberships]);
  /** The instance refused this membership. That is final, whatever the next check can reach. */
  function lose() {
    forgetWorkspace();
    cache.setQueryData<Access>(
      queryKey,
      (known) =>
        known && {
          can_create: known.can_create,
          workspaces: known.workspaces.filter((w) => w.workspace_id !== workspaceId),
          denied: "ended",
        },
    );
    // Replaces any check that began before.
    void access.refetch();
  }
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
      signal: AbortSignal.timeout(15000),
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
  /** The accounts here, for whoever helps people who are locked out. */
  const helping = { client, actor, username, signedOut: refresh };
  function landing(content: ReactNode) {
    const helps = access.data?.can_create && !access.data.workspaces.length;
    return (
      <StatusPanel header={header}>
        <p className="wrap-anywhere text-text-2">
          Signed in as <strong>{username}</strong>
          {firstSetup ? ", the instance administrator." : "."}
        </p>
        {content}
        {sessions}
        {helps && <Accounts {...helping} landing recheck={() => void access.refetch()} />}
      </StatusPanel>
    );
  }
  if (access.isPending)
    return (
      <StatusPanel>
        <p role="status" className="text-center text-text-2">
          Checking workspace access…
        </p>
      </StatusPanel>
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
              Could not check workspace access. Check your connection and try again.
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
  const starts = (
    <>
      <Button className="max-sm:h-11" onClick={() => void navigate({ to: "/join" })}>
        Join a workspace
      </Button>
      {can_create && (
        <Button variant="outline" className="max-sm:h-11" onClick={() => setCreating(true)}>
          New workspace
        </Button>
      )}
    </>
  );
  if (denied && !(creating && can_create))
    return landing(
      <AccessEnded
        departure={departure}
        asking={asking}
        ask={() => void confirmDeparture()}
        workspaces={workspaces}
        open={(workspace) => {
          if (workspace.workspace_id !== workspaceId) return enter(workspace);
          opened.current = undefined;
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
  const lastKey = `snowblocks:last:${actor.instance_id}:${actor.account_id}`;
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
      <Suspense
        fallback={
          <StatusPanel>
            <p role="status" className="text-center text-text-2">
              Opening workspace…
            </p>
          </StatusPanel>
        }
      >
        <Station
          {...{
            client,
            actor,
            username,
            current,
            workspaces,
            sessions,
            enter,
            lastKey,
          }}
          device={device}
          signedOut={refresh}
          denied={lose}
          unchecked={access.isError}
          reached={() => {
            if (access.isError) void access.refetch();
          }}
          canCreate={can_create}
          join={() => void navigate({ to: "/join" })}
          create={() => {
            // The page knows more by now, and reads it again when it is back.
            device.current.first = undefined;
            device.current.recent = undefined;
            setCreating(true);
          }}
          refresh={() => void access.refetch()}
          accounts={can_create && <Accounts {...helping} recheck={people.recheck} />}
          team={
            <>
              <TeamSettings {...people} />
              <Ownership {...people} depart={(act) => depart(act, current)} />
            </>
          }
        />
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
    );
  }
  if (asked)
    return landing(
      <section className="flex flex-col items-start gap-3">
        <div className="flex flex-col gap-1">
          <h2 ref={continueHere} tabIndex={-1} className="type-title text-lg outline-none">
            You can’t create a workspace here
          </h2>
          <p className="text-pretty text-text-2">
            Only the administrator of this instance can. Ask them, or join your team with the
            invitation link you were sent.
          </p>
        </div>
        <Button className="w-full max-sm:h-11" onClick={() => void navigate({ to: "/join" })}>
          Join a workspace
        </Button>
        <Leave />
      </section>,
    );
  const last = readId("localStorage", lastKey);
  const target = workspaces.find((w) => w.workspace_id === last) ?? workspaces[0];
  if (!current && target && !denied)
    return (
      <Navigate
        replace
        {...resume(actor, target)}
        to="/instances/$instanceId/workspaces/$workspaceId"
        params={{
          instanceId: actor.instance_id,
          workspaceId: target.workspace_id,
        }}
      />
    );
  return landing(
    <section className="flex flex-col gap-2">
      <h2 ref={continueHere} tabIndex={-1} className="type-title text-lg outline-none">
        No workspaces yet
      </h2>
      <p className="text-pretty text-text-2">
        {can_create
          ? "Create one, or join one with an invitation link."
          : "Ask a colleague for an invitation link, then use it here."}
      </p>
      {starts}
    </section>,
  );
}

function focusName(field: HTMLInputElement | null) {
  field?.focus();
}

function CreateWorkspace({
  actor,
  client,
  firstSetup,
  refresh,
  enter,
  cancel,
}: Omit<AccessProps, "workspaceId"> & {
  enter: (workspace: Workspace) => void;
  cancel: () => void;
}) {
  const key = `snowblocks:create:${actor.instance_id}:${actor.account_id}:${firstSetup ? "first" : "later"}`;
  const [receipt, setReceipt] = useState(() => readId("sessionStorage", key));
  function forget() {
    saveId("sessionStorage", key);
    setReceipt(undefined);
    setError(undefined);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"name" | "unknown">();
  useOpenForm(true);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const field = form.elements.namedItem("name");
    if (!(field instanceof HTMLInputElement)) return;
    setError(undefined);
    setPending(true);
    const creationId = receipt ?? crypto.randomUUID();
    saveId("sessionStorage", key, creationId);
    try {
      const result = await client.POST("/api/workspaces/create", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: {
          actor,
          name: field.value,
          creation_id: creationId,
          first_setup: firstSetup,
        },
      });
      if (!form.isConnected) return;
      if (result.data) {
        forget();
        enter(result.data);
      } else if (result.error?.error === "invalid_name") {
        if (!receipt) forget();
        setError("name");
        field.focus();
      } else if (
        [401, 403].includes(result.response.status) ||
        (firstSetup && result.response.status === 409)
      )
        refresh();
      else {
        setReceipt(creationId);
        setError("unknown");
      }
    } catch {
      setReceipt(creationId);
      setError("unknown");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      method="post"
      className="surface-card flex flex-col gap-4 rounded-xl p-4"
      onSubmit={(event) => void submit(event)}
    >
      <h2 className="type-title text-lg">
        {firstSetup ? "Set up your first workspace" : "New workspace"}
      </h2>
      <label className="flex flex-col gap-1.5 font-medium">
        Workspace name
        <Input
          name="name"
          autoComplete="off"
          ref={firstSetup ? undefined : focusName}
          readOnly={pending}
          aria-invalid={error === "name"}
          aria-describedby="workspace-hint"
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
        />
      </label>
      <p id="workspace-hint" className="-mt-2 text-sm text-text-2">
        {error === "name" ? (
          <span role="alert" className="text-destructive">
            Use 1–100 characters for the name.
          </span>
        ) : (
          "Use the name of your business or team."
        )}
      </p>
      {error === "unknown" && (
        <p role="alert" className="text-destructive">
          Could not confirm creation. Submit again to retry safely.
        </p>
      )}
      {receipt && !firstSetup && (
        <div className="flex flex-col gap-2">
          <p className="text-sm text-text-2">
            Enter the same name to retry your last request. Starting a separate request can create
            another workspace with that name.
          </p>
          <Button
            type="button"
            className="max-sm:h-11"
            variant="outline"
            disabled={pending}
            onClick={forget}
          >
            Start a separate request
          </Button>
        </div>
      )}
      <div className="flex gap-2">
        {!firstSetup && (
          <Button
            type="button"
            className="max-sm:h-11"
            variant="ghost"
            disabled={pending}
            onClick={cancel}
          >
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          className="flex-1 max-sm:h-11"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? "Creating…" : "Create workspace"}
        </Button>
      </div>
    </form>
  );
}
