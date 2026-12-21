import { Input } from "@base-ui/react/input";
import { uuid, type SnowblocksApiClient, type components } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { lazy, Suspense, useState, type SubmitEvent } from "react";

import { privateRequest } from "@/components/account";
import { Button } from "@/components/ui/button";

const WorkspaceSwitcher = lazy(() => import("@/components/workspace-switcher"));

type Workspace = components["schemas"]["Workspace"];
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
      <h2 className="type-title text-lg">Workspace unavailable</h2>
      <Link to="/" className="inline-flex min-h-11 items-center underline">
        Return to this instance
      </Link>
    </div>
  );
}

export function WorkspaceAccess({ actor, client, workspaceId, firstSetup, refresh }: AccessProps) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const access = useQuery({
    queryKey: ["workspaces", actor, workspaceId],
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const options = {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
      };
      let current: Workspace | undefined;
      if (workspaceId !== undefined) {
        const destination = { workspace_id: workspaceId };
        const opened = await client.POST("/api/workspaces/{workspace_id}/open", {
          ...options,
          params: { path: destination },
          body: { actor, ...destination },
        });
        if (opened.response.status === 401 && !signal.aborted) refresh();
        if (opened.response.status === 403) return null;
        if (!opened.data || opened.data.workspace_id !== workspaceId)
          throw new Error("Cannot verify workspace");
        current = opened.data;
      }
      const result = await client.POST("/api/workspaces", { ...options, body: actor });
      if (result.response.status === 401 && !signal.aborted) refresh();
      if (!result.data) throw new Error("Cannot verify memberships");
      if (current && !result.data.workspaces.some((w) => w.workspace_id === workspaceId))
        return null;
      return { ...result.data, current };
    },
  });
  function enter(workspace: Workspace) {
    void navigate({
      to: "/instances/$instanceId/workspaces/$workspaceId",
      params: { instanceId: actor.instance_id, workspaceId: workspace.workspace_id },
    });
  }
  if (access.isPending) return <p role="status">Checking workspace access…</p>;
  if (access.isError)
    return <p role="alert">Could not check workspace access. Select Retry to reconnect.</p>;
  if (!access.data) return <Unavailable />;
  const { current, workspaces, can_create } = access.data;
  const setup = firstSetup && workspaces.length === 0;
  if (can_create && (creating || setup)) {
    return (
      <CreateWorkspace
        actor={actor}
        client={client}
        firstSetup={setup}
        enter={enter}
        refresh={refresh}
        cancel={() => setCreating(false)}
      />
    );
  }
  if (!workspaces.length)
    return (
      <section className="flex flex-col gap-2">
        <h2 className="type-title text-lg">No workspaces yet</h2>
        <p className="text-text-2">
          Open an invitation link to join a workspace with this account.
        </p>
        {can_create && (
          <Button className="max-sm:h-11" onClick={() => setCreating(true)}>
            New workspace
          </Button>
        )}
      </section>
    );
  return (
    <section className="flex flex-col gap-2">
      <h2 className="type-title text-lg wrap-anywhere">{current?.name ?? "Your workspaces"}</h2>
      <Suspense fallback={<p role="status">Loading switcher…</p>}>
        <WorkspaceSwitcher
          workspaces={workspaces}
          workspaceId={workspaceId}
          canCreate={can_create}
          enter={enter}
          create={() => setCreating(true)}
          refresh={() => void access.refetch()}
        />
      </Suspense>
    </section>
  );
}

function focusName(field: HTMLInputElement | null) {
  field?.focus();
}

// Keep only the opaque receipt, never workspace names or credentials.
// Storage can be disabled. A mounted page can still retry in memory.
const receipts = new Map<string, string>();
function pendingCreation(key: string) {
  try {
    const id = sessionStorage.getItem(key);
    if (id && uuid.test(id)) return id;
  } catch {
    // Private storage is optional.
  }
  return receipts.get(key);
}

function rememberCreation(key: string, id?: string) {
  if (id) receipts.set(key, id);
  else receipts.delete(key);
  try {
    if (id) sessionStorage.setItem(key, id);
    else sessionStorage.removeItem(key);
  } catch {
    // Use the in-memory receipt.
  }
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
  const [receipt, setReceipt] = useState(() => pendingCreation(key));
  function forget() {
    rememberCreation(key);
    setReceipt(undefined);
    setError(undefined);
  }
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<"name" | "unknown">();

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const field = form.elements.namedItem("name");
    if (!(field instanceof HTMLInputElement)) return;
    setError(undefined);
    setPending(true);
    const creationId = receipt ?? crypto.randomUUID();
    rememberCreation(key, creationId);
    try {
      const result = await client.POST("/api/workspaces/create", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor, name: field.value, creation_id: creationId, first_setup: firstSetup },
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
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 text-base font-normal outline-offset-1 focus-visible:outline-2 sm:h-9 sm:text-sm"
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
