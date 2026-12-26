import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type ReactNode } from "react";

import { LaunchFailure, useLaunch } from "@/components/outside";
import { called, PersonPicture, type Person } from "@/components/person";
import { PictureButtons } from "@/components/picture-buttons";
import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { accessChanged } from "@/features/workspace/queries";
import { ask, privateRequest } from "@/lib/api";
import { day } from "@/lib/dates";
import { host, useDesktop } from "@/lib/desktop";
import { useWhileShown } from "@/lib/while-shown";
import { sessionsKey, useAccount } from "./queries";
import { ChangeEmail, ChangeName, ChangePassword } from "./questions";
import { SessionSettings } from "./session-settings";

type Actor = components["schemas"]["AccountContext"];

const happened: Record<
  components["schemas"]["Happened"],
  (by: Person | undefined, username: string) => string
> = {
  password_changed: () => "You changed your password",
  password_reset: (by) =>
    `A new password was set with a link from ${by ? called(by) : "an administrator"}`,
  email_changed: () => "You changed your email address",
  password_recovered: () => "Your password was replaced on the computer that runs Snowblocks",
  link_made: (by) => `${by ? called(by) : "An administrator"} made a link to set a new password`,
  link_cancelled: (by) =>
    `${by ? called(by) : "An administrator"} cancelled a link to set a new password`,
  administrator_made: (by) => `${by ? called(by) : "An administrator"} made you an administrator`,
  administrator_removed: (by, username) =>
    by?.username === username
      ? "You stopped being an administrator"
      : `${by ? called(by) : "An administrator"} removed you as administrator`,
};

/** Everything someone can do about their own account. */
export function AccountSettings({
  client,
  actor,
  username,
  changed,
  refresh,
}: {
  client: SnowblocksApiClient;
  actor: Actor;
  username: string;
  /** This device was signed out. */
  changed: () => void;
  /** The session here is not what it was. */
  refresh: () => void;
}) {
  const desktop = useDesktop();
  const cache = useQueryClient();
  const whileShown = useWhileShown();
  const [asking, setAsking] = useState<"name" | "email" | "password">();
  /** A question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const opener = useRef<Element>(null);
  const details = useAccount(client, actor, () => whileShown(refresh));
  const { data } = details;
  const signedOut = () => whileShown(refresh);
  const done = async (text: string) => {
    setNotice(text);
    // The other sessions may be over, so the list of them is not what it was.
    await Promise.all([details.refetch(), cache.refetchQueries({ queryKey: sessionsKey(actor) })]);
    setPending(false);
    setAsking(undefined);
  };
  const change = (what: NonNullable<typeof asking>, label: string) => (
    <Button
      variant="outline"
      className="max-sm:h-11 max-sm:flex-1"
      aria-label={label}
      onClick={() => {
        opener.current = document.activeElement;
        setNotice("");
        setAsking(what);
      }}
    >
      Change
    </Button>
  );
  const question = { client, actor, username, signedOut, done, pending, setPending };
  return (
    <section aria-labelledby="you" className="flex flex-col gap-(--space-3)">
      <h2 ref={heading} tabIndex={-1} className="type-title w-fit text-lg outline-none" id="you">
        You
      </h2>
      <div className="surface-card rounded-xl px-(--space-4)">
        <div className="divide-y divide-hair">
          <Row
            title="Photo"
            media={data && <PersonPicture person={data} className="size-9 text-sm" />}
            text={!data && (details.isError ? "Could not load it." : "Loading…")}
            actions={
              data && (
                <PictureButtons
                  what="photo"
                  leave={() => heading.current?.focus()}
                  picture={data.photo ?? null}
                  save={({ from, image }) =>
                    ask(
                      () =>
                        image === null
                          ? client.POST("/api/account/photo/remove", {
                              ...privateRequest,
                              signal: AbortSignal.timeout(15000),
                              body: { actor, from },
                            })
                          : client.POST("/api/account/photo", {
                              ...privateRequest,
                              signal: AbortSignal.timeout(65000),
                              body: { actor, from, image },
                            }),
                      signedOut,
                    )
                  }
                  look={() => Promise.all([details.refetch(), accessChanged(cache)])}
                />
              )
            }
          />
          <Row
            title="Name"
            text={
              data ? <bdi>{data.name}</bdi> : details.isError ? "Could not load it." : "Loading…"
            }
            actions={data && change("name", "Change name")}
          />
          <Row
            title="Email address"
            text={data ? data.email : details.isError ? "Could not load it." : "Loading…"}
            actions={data && !desktop && change("email", "Change email address")}
          />
          {desktop ? (
            <InBrowser connection={desktop.connection?.id} />
          ) : (
            <Row
              title="Password"
              text="Changing it logs you out everywhere else."
              actions={change("password", "Change password")}
            />
          )}
          {details.isError && (
            <div className="flex flex-wrap items-center justify-between gap-2 py-(--space-3)">
              <p role="alert">
                {data
                  ? "Could not check for recent changes. These may be out of date."
                  : "Could not load recent changes."}
              </p>
              <Button
                variant="outline"
                className="max-sm:h-11"
                disabled={details.isFetching}
                focusableWhenDisabled
                onClick={() => {
                  heading.current?.focus();
                  void details.refetch();
                }}
              >
                Retry
              </Button>
            </div>
          )}
        </div>
        {/* Always there, so that a screen reader announces what appears in it. */}
        <div role="status">
          {notice && (
            <p className="border-t border-hair py-(--space-3) text-pretty wrap-anywhere">
              {notice}
            </p>
          )}
        </div>
      </div>
      <SessionSettings {...{ client, actor, changed, refresh }} />
      {data && data.events.length > 0 && (
        <section
          aria-labelledby="changes"
          className="surface-card rounded-xl px-(--space-4) pb-(--space-3)"
        >
          <h3 id="changes" className="py-(--space-3) font-medium">
            Recent changes
          </h3>
          <ul className="flex flex-col gap-(--space-2-5)">
            {data.events.map(({ what, by, at, times }) => (
              <li key={what + at}>
                <p className="text-pretty wrap-anywhere">
                  {happened[what](by ?? undefined, username)}
                  {times > 1 && `, ${times} times that day`}
                </p>
                <p className="text-xs text-text-2">{day(at)}</p>
              </li>
            ))}
          </ul>
          <p className="mt-(--space-3) text-pretty text-text-2">
            If one of these wasn’t you, change your password.
          </p>
        </section>
      )}
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && (
          <AlertDialogContent
            finalFocus={() =>
              opener.current?.isConnected ? (opener.current as HTMLElement) : heading.current
            }
          >
            {asking === "password" ? (
              <ChangePassword {...question} />
            ) : (
              data &&
              (asking === "name" ? (
                <ChangeName
                  {...question}
                  name={data.name}
                  look={async () => (await details.refetch()).data?.name}
                  changed={() => void accessChanged(cache)}
                />
              ) : (
                <ChangeEmail
                  {...question}
                  email={data.email}
                  look={async () => (await details.refetch()).data?.email}
                />
              ))
            )}
          </AlertDialogContent>
        )}
      </AlertDialog>
    </section>
  );
}

function Row({
  title,
  text,
  media,
  actions,
}: {
  title: string;
  text?: ReactNode;
  media?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 py-(--space-3)">
      <div className="flex min-w-0 flex-1 basis-52 items-center gap-3">
        {media}
        <div className="min-w-0">
          <h3 className="font-medium">{title}</h3>
          {text && <div className="text-pretty wrap-anywhere text-text-2">{text}</div>}
        </div>
      </div>
      {actions && <div className="flex gap-2 max-sm:w-full">{actions}</div>}
    </div>
  );
}

/** Passwords belong in the system browser, so this app never shows a field for one. */
function InBrowser({ connection }: { connection: string | undefined }) {
  const { failure, launch } = useLaunch();
  return (
    <Row
      title="Password"
      text={
        <>
          Change it or your email address in your browser, under Settings and You. A new password
          also logs you out here, and changes that aren’t saved yet are lost.
          <LaunchFailure error={failure} />
        </>
      }
      actions={
        connection && (
          <Button variant="outline" onClick={() => launch(() => host.openInstance(connection))}>
            Open in browser
          </Button>
        )
      }
    />
  );
}
