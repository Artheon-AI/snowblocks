// PROTOTYPE ONLY. Who is in a workspace and who is invited, for the settings, the invite window
// and Get started. What changes here stays in memory.
import { useMemo } from "react";

import { PEOPLE, ROLES, type Role } from "../data";
import { roleIn, useRole, workspaceOf } from "../nav";
import { store, useProto, type Invitation, type Member, type ProtoState } from "../state";

const YOU = "mara";

const MEMBERS: Record<string, Member[]> = {
  labs: [
    { person: YOU, role: "Owner" },
    { person: "jonas", role: "Admin" },
    { person: "priya", role: "Editor" },
  ],
  advisory: [
    { person: YOU, role: "Owner" },
    { person: "teo", role: "Viewer" },
  ],
  sandbox: [{ person: YOU, role: "Owner" }],
  glasswing: [
    { person: "ilse", role: "Owner" },
    { person: YOU, role: "Editor" },
  ],
};
const INVITATIONS: Record<string, Invitation[]> = {
  labs: [
    { id: "i-1", role: "Viewer", by: YOU, state: "open", detail: "30 Dec 2026, 09:12" },
    { id: "i-2", role: "Editor", by: YOU, state: "accepted", detail: "priya" },
    { id: "i-3", role: "Viewer", by: "jonas", state: "expired", detail: "12 Dec 2026, 15:40" },
  ],
};

type Slice = Pick<ProtoState, "ws" | "tweaks" | "members" | "invitations">;

/** A first visit starts with you alone, whatever the workspace holds otherwise. */
const keyOf = (s: Slice) => (s.tweaks.scenario === "first" ? `${s.ws}:first` : s.ws);

export function membersOf(s: Slice): Member[] {
  const key = keyOf(s);
  const members = s.members[key] ?? MEMBERS[key] ?? [{ person: YOU, role: "Owner" }];
  const mine = roleIn(s, workspaceOf(s.ws));
  // The "You are" tweak hands your workspace to somebody else.
  if (mine === "Owner" || members.find((m) => m.person === YOU)?.role !== "Owner") return members;
  const heir = members.find((m) => m.person !== YOU)?.person ?? "jonas";
  return [
    { person: heir, role: "Owner" },
    { person: YOU, role: mine },
    ...members.filter((m) => m.person !== YOU && m.person !== heir),
  ];
}
export const invitationsOf = (s: Slice): Invitation[] =>
  s.invitations[keyOf(s)] ?? INVITATIONS[keyOf(s)] ?? [];

export function useMembers(): Member[] {
  const ws = useProto((s) => s.ws);
  const tweaks = useProto((s) => s.tweaks);
  const members = useProto((s) => s.members);
  return useMemo(() => membersOf({ ws, tweaks, members, invitations: {} }), [ws, tweaks, members]);
}
export function useInvitations(): Invitation[] {
  const ws = useProto((s) => s.ws);
  const tweaks = useProto((s) => s.tweaks);
  const invitations = useProto((s) => s.invitations);
  return useMemo(
    () => invitationsOf({ ws, tweaks, invitations, members: {} }),
    [ws, tweaks, invitations],
  );
}

/** The name and address of a member, by their username. */
export const personOf = (id: string): { name: string; email: string } =>
  PEOPLE.find((person) => person.id === id) ?? OTHERS[id] ?? { name: id, email: "" };
/** Members of workspaces that are not the team's own. */
const OTHERS: Record<string, { name: string; email: string }> = {
  ilse: { name: "Ilse Brandt", email: "ilse@glasswing.example" },
};

export const isYou = (person: string): boolean => person === YOU;

export function saveMembers(change: (members: Member[]) => Member[]): void {
  store.set((s) => ({ members: { ...s.members, [keyOf(s)]: change(membersOf(s)) } }));
}
function saveInvitations(change: (invitations: Invitation[]) => Invitation[]): void {
  store.set((s) => ({
    invitations: { ...s.invitations, [keyOf(s)]: change(invitationsOf(s)) },
  }));
}

/** The roles someone may give. Only the Owner appoints Admins. */
export function useRolesToGive(): Role[] {
  const role = useRole();
  return ROLES.slice(role === "Owner" ? 1 : 2);
}

const inAWeek = () =>
  new Date(Date.now() + 7 * 86_400_000).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });

/** Make an invitation, in the place of an earlier one if there is one. Returns its link. */
export function makeInvitation(role: Role, origin: string, replaces?: string): string {
  saveInvitations((list) => {
    const made: Invitation = {
      id: crypto.randomUUID(),
      role,
      by: YOU,
      state: "open",
      detail: inAWeek(),
    };
    const at = list.findIndex((entry) => entry.id === replaces);
    return at === -1 ? [made, ...list] : list.with(at, made);
  });
  return `${origin}/join#7Yk2QmT9wXc4RzB1vN8sLd5HfJ3pGa6E`;
}

export function revokeInvitation(id: string): void {
  saveInvitations((list) =>
    list.map((entry) => (entry.id === id ? { ...entry, state: "revoked" } : entry)),
  );
}

export const withArticle = (role: Role): string =>
  role === "Editor" || role === "Admin" || role === "Owner" ? `an ${role}` : `a ${role}`;
