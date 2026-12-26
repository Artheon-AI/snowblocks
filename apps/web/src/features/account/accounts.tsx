import { useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";

import { CopyLink } from "@/components/copy-link";
import { LaunchFailure, useLaunch } from "@/components/outside";
import { called } from "@/components/person";
import { AlertDialog, AlertDialogContent } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { ask, privateRequest } from "@/lib/api";
import { host, useDesktop } from "@/lib/desktop";
import { linkTo } from "@/lib/invitation";
import { useWhileShown } from "@/lib/while-shown";
import { AccountRow } from "./account-row";
import { MakeLink, type Account, type AccountsProps } from "./make-link";
import { accountsKey, useAccounts } from "./queries";
import { SetAdministrator } from "./set-administrator";

/** Everyone with an account here, who administers the instance, and links for a new password. */
export function Accounts(props: AccountsProps) {
  const desktop = useDesktop();
  const heading = useRef<HTMLHeadingElement>(null);
  return (
    <section aria-labelledby="accounts" className="flex flex-col gap-(--space-3)">
      <h2
        ref={heading}
        id="accounts"
        tabIndex={-1}
        className="type-title w-fit text-lg outline-none"
      >
        Accounts
      </h2>
      {desktop ? (
        <InBrowser connection={desktop.connection?.id} landing={props.landing} />
      ) : (
        <List {...props} leave={() => heading.current?.focus()} />
      )}
    </section>
  );
}

/** Links and administrators need a password, which the app sends only to let someone in. */
function InBrowser({
  connection,
  landing,
}: {
  connection: string | undefined;
  landing: boolean | undefined;
}) {
  const { failure, launch } = useLaunch();
  return (
    <div className="surface-card flex flex-wrap items-center justify-between gap-3 rounded-xl p-(--space-4)">
      <div className="min-w-0 flex-1 basis-52 text-pretty text-text-2">
        {landing
          ? "Make password links and choose administrators in your browser, under Account."
          : "Make password links and choose administrators in your browser, under Settings and Snowblocks instance."}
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
  const [asking, setAsking] = useState<{ about: "link" | "administrator"; account: Account }>();
  /** A question stays until its answer is known. */
  const [pending, setPending] = useState(false);
  const [cancelling, setCancelling] = useState<string>();
  const [failed, setFailed] = useState<Account>();
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<{ account: Account; link: string; id: string }>();
  const opener = useRef<Element>(null);
  const dialog = useRef<HTMLDivElement>(null);
  /** The question ended with a new link. */
  const renewed = useRef(false);
  const copyButton = useRef<HTMLButtonElement>(null);
  const cache = useQueryClient();
  const list = useAccounts(client, actor, {
    signedOut: () => whileShown(signedOut),
    recheck: () => whileShown(recheck),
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
  const administrators = data?.accounts.filter((one) => one.instance_admin).length;
  const question = (about: "link" | "administrator", account: Account, from: Element | null) => {
    opener.current = from;
    renewed.current = false;
    setFailed(undefined);
    setAsking({ about, account });
  };
  const now = made && latest(made.account)?.link_id;
  const replaced = made && now && now !== made.id;
  async function linked(account: Account, secret: string, id: string) {
    setMade(undefined);
    // The list may not come. It says whether this is still the latest one if it does.
    cache.setQueryData<typeof data>(accountsKey(actor), (old) => {
      const until = new Date(Date.now() + 24 * 3600_000).toISOString();
      const accounts = old?.accounts.map((one) =>
        one.account_id === account.account_id ? { ...one, link_id: id, link_until: until } : one,
      );
      return old && accounts && { ...old, accounts };
    });
    const now = (await list.refetch()).data ?? data;
    if (!now) return;
    renewed.current = now.accounts.some((one) => one.link_id === id);
    setMade({ account, id, link: linkTo(now.reset_address, actor.instance_id, secret) });
    setAsking(undefined);
  }
  const asked = {
    ...{ client, actor, username, pending, setPending },
    signedOut: () => whileShown(signedOut),
    recheck: () => whileShown(recheck),
  };
  return (
    <div className="surface-card rounded-xl px-(--space-4)">
      {/* Gone once this link is: used, cancelled, replaced or over. */}
      {made && latest(made.account)?.link_id === made.id && (
        <div className="border-b border-hair py-(--space-3)">
          <CopyLink
            key={made.link}
            link={made.link}
            label={`Link for ${called(made.account)}`}
            hint="Send it only to them, because whoever has it can set the password. It works once, for 24 hours, and you won’t see it again."
            copied={`Copied. Send it only to ${called(made.account)}.`}
            first={copyButton}
            leave={leave}
            done={() => setMade(undefined)}
          />
        </div>
      )}
      <div role="status">
        {replaced && (
          <p className="border-b border-hair py-(--space-3) text-pretty wrap-anywhere">
            Someone made a newer link for {called(made.account)}, so yours doesn’t work any more.
          </p>
        )}
      </div>
      {list.isPending && (
        <div className="flex min-h-[calc(var(--item-h)+8px)] items-center">
          <p role="status" className="sr-only">
            Loading accounts…
          </p>
          <span aria-hidden className="skeleton h-3 w-40 rounded-xs" />
        </div>
      )}
      {data && (
        <ul aria-label="Accounts" className="divide-y divide-hair">
          {data.accounts.map((account) => (
            <AccountRow
              key={account.account_id}
              {...{ account, leave }}
              own={account.account_id === actor.account_id}
              only={administrators === 1}
              busy={!!cancelling}
              link={(from) => question("link", account, from)}
              cancel={() => void cancel(account)}
              setAdministrator={(from) => question("administrator", account, from)}
            />
          ))}
        </ul>
      )}
      <div role="alert">
        {failed && latest(failed)?.link_until && (
          <p className="border-t border-hair py-(--space-3) text-pretty wrap-anywhere text-destructive">
            Could not confirm that the link for {called(failed)} was cancelled. Try again.
          </p>
        )}
      </div>
      {list.isError && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-hair py-(--space-3) not-first:border-t">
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
            ref={dialog}
            initialFocus={() =>
              dialog.current?.querySelector<HTMLElement>('input[name="current"]') ?? true
            }
            finalFocus={() =>
              // The new link appears in the same moment, and then takes the keyboard.
              renewed.current
                ? (copyButton.current ?? false)
                : opener.current?.isConnected
                  ? (opener.current as HTMLElement)
                  : true
            }
          >
            {asking.about === "administrator" ? (
              <SetAdministrator
                {...asked}
                account={asking.account}
                administrator={!asking.account.instance_admin}
                done={async () => {
                  await list.refetch();
                  setAsking(undefined);
                  // Whoever stopped being one has no accounts to look at any more.
                  if (asking.account.account_id === actor.account_id) asked.recheck();
                }}
              />
            ) : (
              <MakeLink
                {...asked}
                account={asking.account}
                replaces={!!latest(asking.account)?.link_until}
                made={(secret, id) => linked(asking.account, secret, id)}
              />
            )}
          </AlertDialogContent>
        )}
      </AlertDialog>
    </div>
  );
}
