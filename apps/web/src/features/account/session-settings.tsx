import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { privateRequest } from "@/lib/api";
import { day } from "@/lib/dates";
import { useWhileShown } from "@/lib/while-shown";
import { beginLeaving } from "@/sync/records/writings";
import { useLosing } from "@/sync/unsaved";
import { useSessions } from "./queries";
import { changeSession } from "./session";
import { useSigningOut } from "./signing-out";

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
  const signingOut = useSigningOut(actor, () => {
    const current = sessions.data?.find((one) => one.current);
    if (current) void revoke(current);
  });

  async function revoke(session: Session) {
    if (pending) return;
    setPending(session.id);
    setFailed(false);
    if (session.current) beginLeaving(actor);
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
    <section aria-labelledby="sessions" className="surface-card rounded-xl px-(--space-4)">
      <h3 id="sessions" className="py-(--space-3) font-medium">
        Active sessions
      </h3>
      {sessions.isPending ? (
        <p role="status" className="pb-(--space-3)">
          Checking devices…
        </p>
      ) : sessions.isError ? (
        <p role="alert" className="pb-(--space-3)">
          Could not load the sessions.
        </p>
      ) : (
        <ul>
          {sessions.data.map((session) => {
            const date = day(session.created_at);
            const label = session.current
              ? "Log out this device"
              : `Log out ${session.device}, ${date}`;
            return (
              <li
                key={session.id}
                className="flex items-center justify-between gap-2 border-t border-hair py-(--space-3)"
              >
                <div className="min-w-0">
                  <p className="font-medium">{session.current ? "This device" : session.device}</p>
                  <p className="text-xs text-text-2">{date}</p>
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
                  onClick={() => (session.current ? signingOut.ask() : void revoke(session))}
                >
                  {pending === session.id ? "Logging out…" : "Log out"}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
      {signingOut.question}
      {failed && (
        <p role="alert" className="pb-(--space-3) text-destructive">
          Could not confirm that it’s logged out.
        </p>
      )}
      {(sessions.isError || failed) && (
        <Button
          className="mb-(--space-3) max-sm:h-11"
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
