import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useRef } from "react";

import { More } from "@/components/more";
import { called } from "@/components/person";
import { ask, privateRequest } from "@/lib/api";
import { drawSecret } from "@/lib/invitation";
import { OwnPassword } from "./own-password";

export type Account = components["schemas"]["Account"];
export type AccountsProps = {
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
/** A question about one account. */
export type QuestionProps = Omit<AccountsProps, "landing"> & {
  account: Account;
  pending: boolean;
  setPending: (pending: boolean) => void;
};

export function MakeLink({
  client,
  actor,
  account,
  replaces,
  signedOut,
  recheck,
  made,
  ...question
}: QuestionProps & {
  replaces: boolean;
  made: (secret: string, id: string) => Promise<void>;
}) {
  /** Asking again after a lost answer gets the same link. */
  const secret = useRef(drawSecret());
  async function send(password: string) {
    let id: string | undefined;
    const refused = await ask(async () => {
      const answer = await client.POST("/api/accounts/reset", {
        ...privateRequest,
        signal: AbortSignal.timeout(15000),
        body: { actor, account_id: account.account_id, password, secret: secret.current },
      });
      id = answer.data?.link_id;
      return answer;
    }, signedOut);
    if (!refused && id) {
      await made(secret.current, id);
      return undefined;
    }
    if (refused === "forbidden") recheck();
    // Something ended that link meanwhile, so the next one is another.
    if (refused === "access_changed") secret.current = drawSecret();
    return refused ?? "unknown";
  }
  return (
    <OwnPassword
      title={`Make a password link for ${called(account)}?`}
      action="Make link"
      doing="Making…"
      problems={{
        forbidden: "You can no longer make a link for this account.",
        access_changed: "Something changed meanwhile. Try again.",
      }}
      unknown="Could not confirm the link. Try again. It isn’t made twice."
      {...{ ...question, send }}
    >
      They can set a new password with it within 24 hours.
      {replaces && " The earlier link stops working at once."}{" "}
      <More label="Who sees this">
        They see that you made the link. Once it’s used, the Owner and Admins of their workspaces
        see that too.
      </More>
    </OwnPassword>
  );
}
