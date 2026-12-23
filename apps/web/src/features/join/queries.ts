import type { components, SnowblocksApiClient } from "@snowblocks/api-client";
import { useQuery } from "@tanstack/react-query";

import { privateRequest } from "@/lib/api";
import type { Invitation } from "@/lib/invitation";

type Actor = components["schemas"]["AccountContext"];
type Preview = components["schemas"]["InvitationPreview"];
type Problem = components["schemas"]["Failure"]["error"];

/** Why a link does not work, and what to do about it. No reason names a workspace. */
export const refusals: Partial<
  Record<Problem, { title: string; text: string; signedIn?: string }>
> = {
  invitation_unknown: {
    title: "This invitation link isn’t valid",
    text: "Part of it may be missing. Copy the whole link and select Use another link, or ask whoever sent it for a new one.",
  },
  invitation_used: {
    title: "This invitation was already used",
    text: "Each link works once. If you used it yourself, sign in with that account. Otherwise ask for a new link.",
    signedIn:
      "Each link works once. If you used it with another account, sign out and use that one. Otherwise ask for a new link.",
  },
  invitation_revoked: {
    title: "This invitation was withdrawn",
    text: "Ask whoever sent it for a new link if you still need access.",
  },
  invitation_replaced: {
    title: "This invitation was replaced by a newer one",
    text: "Use the latest link you were sent, or ask for it again.",
  },
  invitation_expired: {
    title: "This invitation has expired",
    text: "Ask whoever sent it for a new link.",
  },
  rate_limited: {
    title: "Too many attempts",
    text: "Wait a minute, then select Retry.",
  },
};
/** What the instance said about the link. A refusal is an answer too. */
export type Known = Preview | { status: "refused"; error: Problem };

export const previewKey = ({ id }: Invitation, actor: Actor | undefined) => [
  "invitation",
  id,
  actor?.account_id ?? null,
];
/** What a link offers whoever is signed in, before they decide. */
export function usePreview({
  client,
  instanceId,
  invitation,
  actor,
  refetchOnWindowFocus,
  signedOut,
}: {
  client: SnowblocksApiClient;
  instanceId: string;
  invitation: Invitation;
  actor: Actor | undefined;
  refetchOnWindowFocus: boolean;
  signedOut: () => void;
}) {
  return useQuery({
    queryKey: previewKey(invitation, actor),
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus,
    queryFn: async ({ signal }): Promise<Known> => {
      const { data, error, response } = await client.POST("/api/invitations/preview", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        body: {
          instance_id: instanceId,
          secret: invitation.secret,
          actor: actor ?? null,
        },
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      if (data) return data;
      if (error && refusals[error.error]) return { status: "refused", error: error.error };
      throw new Error("Cannot check the invitation");
    },
  });
}
