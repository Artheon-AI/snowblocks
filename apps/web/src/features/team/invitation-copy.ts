import type { components } from "@snowblocks/api-client";

import { called } from "@/components/person";
import type { Problem } from "@/lib/api";
import { day } from "@/lib/dates";

type Role = components["schemas"]["Role"];
type Invitation = components["schemas"]["Invitation"];
/**
 * One link someone asked for. Until its outcome is known, trying again repeats it with
 * the same secret, so there is one invitation and the link on screen is the one that works.
 */
export type Attempt = {
  operation_id: string;
  secret: string;
  role: Role;
};
/** An invitation as this page knows it now. The list leaves out those that were replaced. */
export type Latest = Omit<Invitation, "state"> & {
  state: Invitation["state"] | "replaced";
};
export type Act = "replace" | "revoke";
/** What someone asked for that did not happen, as far as anyone knows. */
export type Failed = {
  act: Act | "create";
  /** The invitation as it was then. */
  about?: Invitation | undefined;
  problem: Problem;
};

type Listed = components["schemas"]["Invitations"];
/** What is known now about an invitation that something here still shows. */
export function latest(shown: Invitation, list: Listed | null | undefined): Latest {
  const { invitation_id: id } = shown;
  const listed = list?.invitations.find((one) => one.invitation_id === id);
  // One in neither list was made just now, and the list could not be read since.
  return listed ?? (list?.replaced.includes(id) ? { ...shown, state: "replaced" } : shown);
}

/** What can be done with an invitation now. Every control and message goes by this. */
export function offers({ state, manageable }: Latest): Record<Act, boolean> {
  const open = manageable && state !== "replaced";
  return { replace: open, revoke: open && state !== "expired" };
}

export function refusal({ act, problem }: Failed) {
  if (problem === "invitation_limit")
    return "This workspace has 50 open invitations. Revoke one you no longer need, then try again.";
  if (problem === "forbidden" || problem === "unauthorized")
    return "You can no longer do this. Your access changed.";
  if (problem === "access_changed")
    return "This invitation was used or changed since you saw it. Check the list.";
  if (act === "revoke") return "Could not confirm that the invitation was revoked. Try again.";
  return "Could not confirm the new link. Try again. It won’t be made twice.";
}

export function describe({ state, accepted_by, invited_by, expires_at }: Latest) {
  if (state === "accepted") return `Accepted by ${accepted_by ? called(accepted_by) : "someone"}`;
  if (state === "revoked") return "Revoked";
  if (state === "replaced") return "Replaced by a newer invitation";
  if (state === "expired") return "Expired";
  if (state === "suspended")
    return `Doesn’t work, because ${called(invited_by)} can’t invite this role now`;
  return `Works until ${day(expires_at)}`;
}
