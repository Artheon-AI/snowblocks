import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useMutation, useMutationState, useQueryClient } from "@tanstack/react-query";

import { Button } from "@/components/ui/button";
import { signOutHere } from "@/features/account/session";
import { useSigningOut } from "@/features/account/signing-out";
import { endLeaving } from "@/sync/records/writings";

/**
 * Logging out, from wherever it is asked for. The menu it was asked in may close and the
 * workspace may change before the answer comes, so it is kept with what this client knows.
 */
export function useLogOut(
  client: SnowblocksApiClient,
  actor: components["schemas"]["AccountContext"],
  loggedOut: () => void,
) {
  const cache = useQueryClient();
  const mutationKey = ["log-out", actor.instance_id, actor.account_id];
  const states = useMutationState({ filters: { mutationKey }, select: (m) => m.state.status });
  function dismiss() {
    const mutations = cache.getMutationCache();
    for (const one of mutations.findAll({ mutationKey })) mutations.remove(one);
  }
  const { mutate } = useMutation({
    mutationKey,
    // Offline it fails at once instead of waiting for a connection.
    networkMode: "always",
    mutationFn: () => signOutHere(client, actor),
    onSuccess: () => {
      dismiss();
      loggedOut();
    },
  });
  const signingOut = useSigningOut(actor, () => {
    if (!cache.isMutating({ mutationKey })) mutate();
  });
  return {
    asked: states.at(-1) === "pending",
    /** Nobody confirmed it. It stays so while they try again. */
    failed: states.includes("error"),
    dismiss: () => {
      endLeaving(actor);
      dismiss();
    },
    start: signingOut.ask,
    question: signingOut.question,
  };
}
export type LoggingOut = ReturnType<typeof useLogOut>;

/** Whoever closed the menu and walks away must not think that it worked. */
export function LogOutNotice({ logOut, inMenu }: { logOut: LoggingOut; inMenu: boolean }) {
  const { asked, failed, dismiss, start, question } = logOut;
  return (
    // An open window hides everything from a screen reader except what has this attribute.
    <div aria-live="assertive">
      {question}
      {failed && !inMenu && (
        <div className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 border-b border-hair bg-(--wash) py-(--space-1-5) pr-(--space-2) pl-(--space-4)">
          <p className="min-w-0 flex-1 basis-56 text-pretty text-destructive">
            Could not confirm that you are logged out.
          </p>
          <div className="flex gap-1">
            <Button variant="ghost" className="max-sm:h-11" disabled={asked} onClick={dismiss}>
              Dismiss
            </Button>
            <Button
              variant="outline"
              className="max-sm:h-11"
              disabled={asked}
              focusableWhenDisabled
              onClick={start}
            >
              {asked ? "Logging out…" : "Log out"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
