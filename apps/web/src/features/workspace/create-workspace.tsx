import { Input } from "@base-ui/react/input";
import type { components } from "@snowblocks/api-client";
import { useState, type SubmitEvent } from "react";

import { Button } from "@/components/ui/button";
import { privateRequest } from "@/lib/api";
import { readId, saveId } from "@/lib/browser-id";
import { useOpenForm } from "@/sync/unsaved";
import type { AccessProps } from "./types";

type Workspace = components["schemas"]["Workspace"];

function focusName(field: HTMLInputElement | null) {
  field?.focus();
}

export function CreateWorkspace({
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
          time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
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
    <section aria-labelledby="new-workspace" className="flex flex-col gap-4">
      <h2 id="new-workspace" className="type-title text-xl">
        {firstSetup ? "Name your workspace" : "New workspace"}
      </h2>
      <form method="post" className="flex flex-col gap-4" onSubmit={(event) => void submit(event)}>
        <label className="flex flex-col gap-1.5 font-medium">
          Workspace name
          <Input
            name="name"
            autoComplete="off"
            ref={focusName}
            readOnly={pending}
            aria-invalid={error === "name"}
            aria-describedby={error === "name" ? "workspace-hint" : undefined}
            className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 sm:h-9"
          />
        </label>
        {error === "name" && (
          <p id="workspace-hint" role="alert" className="-mt-2 text-destructive">
            Use 1 to 100 characters.
          </p>
        )}
        {error === "unknown" && (
          <p role="alert" className="text-destructive">
            Could not confirm the new workspace. Try again. It isn’t made twice.
          </p>
        )}
        {receipt && !firstSetup && (
          <div className="flex flex-col gap-2">
            <p className="text-pretty text-text-2">
              Your last try may have worked. Use the same name to try it again, or start over, which
              can leave you with two workspaces.
            </p>
            <Button
              type="button"
              className="max-sm:h-11"
              variant="outline"
              disabled={pending}
              onClick={forget}
            >
              Start over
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
    </section>
  );
}
