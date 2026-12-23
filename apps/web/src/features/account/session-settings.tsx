import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { useLosing } from "@/sync/unsaved";
import { useWhileShown } from "@/lib/while-shown";
import { privateRequest } from "@/lib/api";
import { useSessions } from "./queries";
import { changeSession } from "./session";

type Session = components["schemas"]["Session"];
type AccountProps = { client: SnowblocksApiClient; changed: () => void };

export function SessionSettings({
  client,
  actor,
  changed,
  refresh,
}: AccountProps & {
  actor: components["schemas"]["AccountContext"];
  refresh: () => void;
}) {
  const whileShown = useWhileShown();
  const lost = useLosing(useQueryClient());
  const [pending, setPending] = useState("");
  const [failed, setFailed] = useState(false);
  const sessions = useSessions(client, actor, refresh);

  async function revoke(session: Session) {
    if (pending) return;
    setPending(session.id);
    setFailed(false);
    try {
      const { response } = await changeSession(actor.instance_id, () =>
        client.POST("/api/sessions/revoke", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, session_id: session.id },
        }),
      );
      if (response.status === 401) whileShown(refresh);
      else if (response.status !== 204) setFailed(true);
      else if (session.current) changed();
      else await sessions.refetch();
    } catch {
      setFailed(true);
    } finally {
      setPending("");
    }
  }

  return (
    <section aria-labelledby="sessions" className="surface-card rounded-xl px-4">
      <h3 id="sessions" className="py-3 font-medium">
        Active sessions
      </h3>
      {sessions.isPending ? (
        <p role="status" className="pb-3">
          Checking devices…
        </p>
      ) : sessions.isError ? (
        <p role="alert" className="pb-3">
          Could not check sessions.
        </p>
      ) : (
        <ul>
          {sessions.data.map((session) => {
            const date = session.created_at ? new Date(session.created_at).toLocaleString() : null;
            const label = session.current
              ? "Sign out this device"
              : `Sign out ${session.device}, ${date ?? "earlier session"}`;
            return (
              <li
                key={session.id}
                className="flex items-center justify-between gap-2 border-t border-hair py-3"
              >
                <div className="min-w-0">
                  <p className="font-medium">{session.current ? "This device" : session.device}</p>
                  <p className="text-xs text-text-2">{date ?? "Earlier session"}</p>
                  {session.current && lost && (
                    <p id="lost-here" className="mt-1 text-pretty">
                      {lost}
                    </p>
                  )}
                </div>
                <Button
                  className="max-sm:h-11"
                  variant="outline"
                  aria-label={label}
                  aria-describedby={session.current && lost ? "lost-here" : undefined}
                  disabled={!!pending}
                  focusableWhenDisabled
                  onClick={() => void revoke(session)}
                >
                  {pending === session.id ? "Signing out…" : "Sign out"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {failed && (
        <p role="alert" className="pb-3 text-destructive">
          Could not confirm sign-out.
        </p>
      )}
      {(sessions.isError || failed) && (
        <Button
          className="mb-3 max-sm:h-11"
          variant="outline"
          disabled={sessions.isFetching}
          onClick={() => {
            setFailed(false);
            void sessions.refetch();
          }}
        >
          Retry
        </Button>
      )}
    </section>
  );
}
