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
