import { uuid, type SnowblocksApiClient, type components } from "@snowblocks/api-client";
import { useState } from "react";

import { called, type Person } from "@/components/person";
import { StatusPanel } from "@/components/status-panel";
import { Button } from "@/components/ui/button";
import { CheckCode } from "@/features/account/browser-sign-in";
import { SignedInAs } from "@/features/account/signed-in-as";
import { privateRequest } from "@/lib/api";
import { useWhileShown } from "@/lib/while-shown";

export type ClientRequest = { instance: string; challenge: string; state: string; port: number };

/** Only public values arrive in the link. Anything unexpected ends the request. */
export function readClientRequest(search: string): ClientRequest | undefined {
  const query = new URLSearchParams(search);
  const read = (name: string, shape: RegExp) => {
    const [value, ...others] = query.getAll(name);
    return value !== undefined && !others.length && shape.test(value) ? value : undefined;
  };
  const instance = read("instance", uuid);
  const challenge = read("challenge", /^[0-9a-f]{64}$/);
  const state = read("state", /^[0-9a-f]{32}$/);
  const port = Number(read("port", /^[1-9]\d{3,4}$/));
  if (!instance || !challenge || !state || !(port >= 1024 && port <= 65535)) return undefined;
  return { instance, challenge, state, port };
}

/** The only destination is this computer. The link chooses just the port. */
function returnToApp(
  { port, state, instance }: ClientRequest,
  answer: { code: string } | { error: "access_denied" },
) {
  const query = new URLSearchParams({ state, instance, ...answer });
  window.location.assign(`http://127.0.0.1:${String(port)}/callback?${String(query)}`);
}

export function ApproveClient({
  actor,
  client,
  request,
  person,
  refresh,
  loggedOut,
}: {
  actor: components["schemas"]["AccountContext"];
  client: SnowblocksApiClient;
  request: ClientRequest;
  person: Person;
  refresh: () => void;
  loggedOut: () => void;
}) {
  const whileShown = useWhileShown();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  async function allow() {
    if (pending) return;
    setPending(true);
    setFailed(false);
    try {
      const { data, response } = await client.POST("/api/client-authorization/approve", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor, challenge: request.challenge, port: request.port },
      });
      if (response.status === 401) return whileShown(refresh);
      if (!data) throw new Error("Approval unavailable");
      returnToApp(request, { code: data.code });
    } catch {
      setFailed(true);
      setPending(false);
    }
  }
  const check = `${request.challenge.slice(0, 4)} ${request.challenge.slice(4, 8)}`.toUpperCase();
  return (
    <StatusPanel
      header={
        <header className="flex flex-col gap-1">
          <h1 id="status-title" className="type-title text-xl">
            Sign in to the Snowblocks app
          </h1>
          <p className="wrap-anywhere text-text-2">
            The app on this computer wants to sign in to {window.location.host} as{" "}
            <strong className="text-foreground">{called(person)}</strong>.
          </p>
        </header>
      }
    >
      <div className="surface-card flex flex-col gap-4 rounded-xl p-4">
        <p>Only allow this if you started it and the app shows the same code.</p>
        <CheckCode value={check} />
        {failed && (
          <p role="alert" className="text-destructive">
            Could not approve the app. Check your connection and try again.
          </p>
        )}
        <div className="flex gap-2">
          <Button
            variant="ghost"
            className="max-sm:h-11"
            disabled={pending}
            onClick={() => returnToApp(request, { error: "access_denied" })}
          >
            Cancel
          </Button>
          <Button
            className="flex-1 max-sm:h-11"
            disabled={pending}
            focusableWhenDisabled
            onClick={() => void allow()}
          >
            {pending ? "Returning to the app…" : "Allow"}
          </Button>
        </div>
      </div>
      <SignedInAs
        {...{ client, actor, person }}
        label="Use another account"
        changed={loggedOut}
        locked={pending}
      />
    </StatusPanel>
  );
}
