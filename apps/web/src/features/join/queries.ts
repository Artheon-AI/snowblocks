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
    text: "Part of it may be missing. Copy the whole link, or ask for a new one.",
  },
  invitation_used: {
    title: "This invitation was already used",
    text: "If that was you, sign in with the account you used. Otherwise ask for a new link.",
    signedIn: "If that was you with another account, use that one. Otherwise ask for a new link.",
  },
  invitation_revoked: {
    title: "This invitation was withdrawn",
    text: "Ask for a new link if you still need one.",
  },
  invitation_replaced: {
    title: "This invitation was replaced by a newer one",
    text: "Use the latest link you were sent.",
  },
  invitation_expired: {
    title: "This invitation has expired",
    text: "Ask for a new link.",
  },
  rate_limited: {
    title: "Too many attempts",
    text: "Wait a minute and try again.",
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
  follow,
  signedOut,
}: {
  client: SnowblocksApiClient;
  instanceId: string;
  invitation: Invitation;
  actor: Actor | undefined;
  /** Whether to look again now and then, and when they return, because things change meanwhile. */
  follow: boolean;
  signedOut: () => void;
}) {
  return useQuery<Known>({
    queryKey: previewKey(invitation, actor),
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: follow,
    // Nobody here belongs to the workspace yet, so nothing tells this page of a new name.
    // A link that was refused stays so, or is checked again when they ask.
    refetchInterval: ({ state }) => follow && state.data?.status !== "refused" && 10000,
    queryFn: async ({ signal }) => {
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
