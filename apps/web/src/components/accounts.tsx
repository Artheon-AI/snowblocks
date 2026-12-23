import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState, type SubmitEvent } from "react";

import { privateRequest } from "@/components/account";
import { ask } from "@/components/account-settings";
import { CopyLink } from "@/components/copy-link";
import { LaunchFailure, useLaunch } from "@/components/desktop/outside";
import { Field, heldUp, Whose } from "@/components/field";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { day } from "@/lib/dates";
import { host, useDesktop } from "@/lib/desktop";
import { useHandOn } from "@/lib/focus";
import { drawSecret, linkTo } from "@/lib/invitation";
import { useOpenForm } from "@/lib/unsaved";
import { useWhileShown } from "@/lib/while-shown";

type Account = components["schemas"]["Account"];
type Problem = components["schemas"]["Failure"]["error"] | "unknown";
type AccountsProps = {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  /** Of the administrator who looks at this. */
  username: string;
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
  /** On the first page, for an administrator without a workspace and so without Settings. */
  landing?: boolean;
};

/** Everyone with an account here, for whoever helps them when they forget their password. */
export function Accounts(props: AccountsProps) {
  const desktop = useDesktop();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <section aria-labelledby="accounts" className="flex flex-col gap-3">
      <div className="flex flex-col gap-1">
        <h2
          ref={heading}
          id="accounts"
          tabIndex={-1}
          className="type-title w-fit text-lg outline-none"
        >
          Accounts
        </h2>
        <p className="text-pretty text-text-2">
          If someone forgets their password, make a link and send it to them. They choose the new
          password themselves.
        </p>
      </div>
      {desktop ? (
        <InBrowser connection={desktop.connection?.id} landing={props.landing} />
      ) : (
        <List {...props} leave={() => heading.current?.focus()} />
      )}
    </section>
  );
}

/** Making a link needs a password, and this app never shows a field for one. */
function InBrowser({
  connection,
  landing,
}: {
  connection: string | undefined;
  landing: boolean | undefined;
}) {
  const { failure, launch } = useLaunch();
  return (
    <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-4">
      <div className="min-w-0 flex-1 basis-52 text-pretty text-text-2">
        {landing
          ? "Do this in your browser, on the page that opens."
          : "Do this in your browser, under Settings and Snowblocks instance."}
        <LaunchFailure error={failure} />
      </div>
      {connection && (
        <Button variant="outline" onClick={() => launch(() => host.openInstance(connection))}>
          Open in browser
        </Button>
      )}
    </div>
  );
}

function List({
  client,
  actor,
  username,
  signedOut,
  recheck,
  leave,
}: AccountsProps & { leave: () => void }) {
  const whileShown = useWhileShown();
  const [asking, setAsking] = useState<Account>();
  /** A question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState<string>();
  const [failed, setFailed] = useState<Account>();
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ account: Account; link: string; id: string }>();
  const opener = useRef<Element>(null);
  /** The question ended with a new link. */
  const renewed = useRef(false);
  const copyButton = useRef<HTMLButtonElement>(null);
  const cache = useQueryClient();
  const queryKey = ["accounts", actor];
  const list = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    refetchInterval: 30000,
    queryFn: async ({ signal }) => {
      const { response, data } = await client.POST("/api/accounts", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: actor,
      });
      if (response.status === 401 && !signal.aborted) whileShown(signedOut);
      if (response.status === 403) {
        if (!signal.aborted) whileShown(recheck);
        return null;
      }
      if (!data) throw new Error("Accounts unavailable");
      return data;
    },
  });
  async function cancel(account: Account) {
    if (cancelling) return;
    setCancelling(account.account_id);
    setFailed(undefined);
    const refused = await ask(
      () =>
        client.POST("/api/accounts/reset/cancel", {
          ...privateRequest,
          signal: AbortSignal.timeout(15000),
          body: { actor, account_id: account.account_id },
        }),
      () => whileShown(signedOut),
    );
    if (refused) setFailed(account);
    // The link of someone else is still the only one they have.
    else setMade((made) => (made?.account.account_id === account.account_id ? undefined : made));
    await list.refetch();
    setCancelling(undefined);
  }
  const { data } = list;
  const latest = (account: Account) =>
    data?.accounts.find((one) => one.account_id === account.account_id);
  const now = made && latest(made.account)?.link_id;
  const replaced = made && now && now !== made.id;
  return (
    <div className="surface-card rounded-xl px-4">
      {/* Gone once this link is: used, cancelled, replaced or over. */}
      {made && latest(made.account)?.link_id === made.id && (
        <div className="border-b border-hair">
          <CopyLink
            key={made.link}
            link={made.link}
            label={`Link for ${made.account.username}`}
            hint="Copy it now. It works once, for 24 hours, and isn’t shown again after you close this. Whoever has it can set the password, so send it only to them."
            copied={`Copied. Send it only to ${made.account.username}.`}
            first={copyButton}
            leave={leave}
            done={() => setMade(undefined)}
          />
        </div>
      )}
      <div role="status">
        {replaced && (
          <p className="border-b border-hair py-3 text-pretty wrap-anywhere">
            Someone made a newer link for {made.account.username}, so yours no longer works.
          </p>
        )}
      </div>
      {list.isPending && (
        <div className="flex min-h-14 items-center">
          <p role="status" className="sr-only">
            Loading accounts…
          </p>
          <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
        </div>
      )}
      {data && (
        <ul aria-label="Accounts" className="divide-y divide-hair">
          {data.accounts.map((account) => (
            <li
              key={account.account_id}
              className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 py-2.5"
            >
              <div className="min-w-0 flex-1 basis-52">
                <p className="font-medium wrap-anywhere">{account.username}</p>
                <p className="text-xs text-pretty text-text-2">{describe(account)}</p>
              </div>
              {!account.instance_admin && (
                <div className="flex gap-2 max-sm:w-full">
                  <Button
                    size="sm"
                    variant="outline"
                    className="max-sm:h-11 max-sm:flex-1"
                    aria-label={`${account.link_until ? "New" : "Make"} link for ${account.username}`}
                    disabled={!!cancelling}
                    focusableWhenDisabled
                    onClick={() => {
                      opener.current = document.activeElement;
                      renewed.current = false;
                      setFailed(undefined);
                      setAsking(account);
                    }}
                  >
                    {account.link_until ? "New link" : "Make link"}
                  </Button>
                  {account.link_until && (
                    <CancelLink
                      {...{ account, leave }}
                      busy={!!cancelling}
                      cancel={() => void cancel(account)}
                    />
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <div role="alert">
        {failed && latest(failed)?.link_until && (
          <p className="border-t border-hair py-3 text-pretty wrap-anywhere text-destructive">
            Could not confirm that the link for {failed.username} was cancelled. Try again.
          </p>
        )}
      </div>
      {list.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-3 not-first:border-t">
          <p role="alert">
            {data
              ? "Could not check the accounts. This list may be out of date."
              : "Could not load the accounts."}
          </p>
          <Button
            className="max-sm:h-11"
            variant="outline"
            disabled={list.isFetching}
            focusableWhenDisabled
            onClick={() => {
              leave();
              void list.refetch();
            }}
          >
            Retry
          </Button>
        </div>
      )}
      <AlertDialog
        open={!!asking}
        onOpenChange={(open) => {
          if (!open && !pending) setAsking(undefined);
        }}
      >
        {asking && data && (
          <AlertDialogContent
            finalFocus={() =>
              // The new link appears in the same moment, and then takes the keyboard.
              renewed.current
                ? (copyButton.current ?? false)
                : opener.current?.isConnected
                  ? (opener.current as HTMLElement)
                  : true
            }
          >
            <MakeLink
              key={asking.account_id}
              {...{
                client,
                actor,
                username,
                account: asking,
                pending,
                setPending,
              }}
              replaces={!!latest(asking)?.link_until}
              signedOut={() => whileShown(signedOut)}
              recheck={() => whileShown(recheck)}
              made={async (secret, id) => {
                setMade(undefined);
                // The list may not come. It says whether this is still the latest one if it does.
                cache.setQueryData<typeof data>(queryKey, (old) => {
                  const until = new Date(Date.now() + 24 * 3600_000).toISOString();
                  const accounts = old?.accounts.map((one) =>
                    one.account_id === asking.account_id
                      ? { ...one, link_id: id, link_until: until }
                      : one,
                  );
                  return old && accounts && { ...old, accounts };
                });
                const now = (await list.refetch()).data;
                setPending(false);
                renewed.current = !!now?.accounts.some((one) => one.link_id === id);
                setMade({
                  ...{ account: asking, id },
                  link: linkTo(data.reset_address, actor.instance_id, secret),
                });
                setAsking(undefined);
              }}
            />
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}

function describe({ instance_admin, email_confirmed, link_until }: Account) {
  if (link_until) return `Link works until ${day(link_until)}`;
  if (instance_admin)
    return "Instance administrator. Sets a new password by email or on the computer that runs Snowblocks";
  return email_confirmed
    ? "Confirmed email address, so they can ask for a link themselves"
    : "No confirmed email address";
}

/** Goes away once there is nothing to cancel, so it hands on the keyboard. */
function CancelLink({
  account,
  busy,
  cancel,
  leave,
}: {
  account: Account;
  busy: boolean;
  cancel: () => void;
  leave: () => void;
}) {
  const part = useRef<HTMLSpanElement>(null);
  useHandOn(part, leave);
  return (
    <span ref={part} className="contents">
      <Button
        size="sm"
        variant="ghost"
        className="max-sm:h-11 max-sm:flex-1"
        aria-label={`Cancel link for ${account.username}`}
        disabled={busy}
        focusableWhenDisabled
        onClick={cancel}
      >
        Cancel link
      </Button>
    </span>
  );
}

function MakeLink({
  client,
  actor,
  username,
  account,
  replaces,
  signedOut,
  recheck,
  made,
  pending,
  setPending,
}: Pick<AccountsProps, "client" | "actor" | "username" | "signedOut" | "recheck"> & {
  account: Account;
  replaces: boolean;
  pending: boolean;
  setPending: (pending: boolean) => void;
  made: (secret: string, id: string) => Promise<void>;
}) {
  useOpenForm(true);
  const [problem, setProblem] = useState<Problem>();
  /** Asking again after a lost answer gets the same link. */
  const secret = useRef(drawSecret());
  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const field = event.currentTarget.elements.namedItem("current") as HTMLInputElement;
    if (!field.value) return field.focus();
    setPending(true);
    setProblem(undefined);
    let id: string | undefined;
    const refused = await ask(async () => {
      const answer = await client.POST("/api/accounts/reset", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: {
          ...{ actor, account_id: account.account_id },
          ...{ password: field.value, secret: secret.current },
        },
      });
      id = answer.data?.link_id;
      return answer;
    }, signedOut);
    if (!refused && id) return made(secret.current, id);
    if (refused === "forbidden") recheck();
    // Something ended that link meanwhile, so the next one is another.
    if (refused === "access_changed") secret.current = drawSecret();
    setPending(false);
    setProblem(refused ?? "unknown");
    if (refused === "wrong_password") field.select();
  }
  return (
    <form method="post" noValidate className="contents" onSubmit={(event) => void submit(event)}>
      <AlertDialogTitle>Make a link for {account.username}?</AlertDialogTitle>
      <AlertDialogDescription className="wrap-anywhere">
        {account.username} can set a new password with it, within 24 hours. Until then nothing
        changes for them.
        {replaces && " The earlier link stops working at once."} They see that you made it, and so
        do the Owner and Admins of their workspaces once it was used.
      </AlertDialogDescription>
      <Whose username={username} />
      <div className="my-1">
        <Field
          label="Your own password"
          name="current"
          type="password"
          autoComplete="current-password"
          readOnly={pending}
          error={problem === "wrong_password" && "This isn’t your current password."}
        />
      </div>
      {problem && problem !== "wrong_password" && (
        <p role="alert" className="text-pretty text-destructive">
          {heldUp[problem] ??
            (problem === "forbidden"
              ? "You can no longer make a link for this account."
              : problem === "access_changed"
                ? "Something changed meanwhile, perhaps your own password. Try again."
                : "Could not confirm the link. Try again. It isn’t made twice.")}
        </p>
      )}
      <div className="mt-2 flex justify-end gap-2">
        <AlertDialogCancel
          disabled={pending}
          render={<Button variant="outline" className="max-sm:h-11 max-sm:flex-1" />}
        >
          Cancel
        </AlertDialogCancel>
        <Button
          type="submit"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? "Making…" : "Make link"}
        </Button>
      </div>
    </form>
  );
}
