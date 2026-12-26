import { called } from "@/components/person";
import { ask, privateRequest } from "@/lib/api";
import type { QuestionProps } from "./make-link";
import { OwnPassword } from "./own-password";

/** Make someone an administrator, or end that, also for the person who asks. */
export function SetAdministrator({
  client,
  actor,
  account,
  administrator,
  signedOut,
  recheck,
  done,
  ...question
}: QuestionProps & { administrator: boolean; done: () => Promise<void> }) {
  const { account_id } = account;
  const name = called(account);
  const own = account_id === actor.account_id;
  async function send(password: string) {
    const body = { actor, account_id, password };
    const request = { ...privateRequest, signal: AbortSignal.timeout(15000), body };
    const refused = await ask(
      () =>
        administrator
          ? client.POST("/api/accounts/administrators", request)
          : client.POST("/api/accounts/administrators/remove", request),
      signedOut,
    );
    if (refused === "forbidden") recheck();
    if (!refused) await done();
    return refused;
  }
  return (
    <OwnPassword
      title={
        administrator
          ? `Make ${name} an administrator?`
          : own
            ? "Stop being an administrator?"
            : `Remove ${name} as administrator?`
      }
      action={administrator ? "Make administrator" : "Remove"}
      doing={administrator ? "Making…" : "Removing…"}
      problems={{
        forbidden: "You’re no longer an administrator, so nothing was changed.",
        last_administrator: "You’re the only administrator now, and one has to stay.",
        access_changed: "Your password changed meanwhile. Try again.",
      }}
      unknown="Could not confirm the change. Try again. It isn’t made twice."
      {...{ ...question, send }}
    >
      {administrator
        ? "They can then create workspaces, change the address of Snowblocks, help anyone set a new password, and remove you as administrator. Workspaces they aren’t in stay closed to them."
        : own
          ? "Only another administrator can make you one again. Your account and workspaces stay."
          : "Their account and workspaces stay."}
    </OwnPassword>
  );
}
