// PROTOTYPE ONLY. The people of a workspace in its General settings: the team, the invitations,
// and handing the workspace over, leaving or deleting it.
import { useState } from "react";
import { toast } from "sonner";

import { leaver, shareOf, type Leaves } from "../blocks/crm/connect/store";
import { useCrm } from "../blocks/crm/model";
import { WORKSPACES, type Role } from "../data";
import { closeSettings, manages, switchWorkspace, useRole, useWorkspace } from "../nav";
import { Question, TextField } from "../shared/form-window";
import { ActorAvatar } from "../shared/identity";
import type { Invitation, Member } from "../state";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import { InviteWindow } from "./invite";
import {
  isYou,
  personOf,
  revokeInvitation,
  saveMembers,
  useInvitations,
  useMembers,
  useRolesToGive,
  withArticle,
} from "./people";
import { List, ListRow, Nothing, Notice, Pick, Section, SettingRow } from "./settings-parts";

// ---------------------------------------------------------------- the team

export function TeamSection() {
  const { workspace } = useWorkspace();
  const members = useMembers();
  const given = useRolesToGive();
  // Everybody sees who is here. Only the Owner and Admins change anything.
  const roles = manages(useRole()) ? given : [];
  const [removing, setRemoving] = useState<Member>();
  const [notice, setNotice] = useState("");
  return (
    <Section title="Members">
      <List label="Members">
        {members.map((member) => (
          <MemberRow
            key={member.person}
            member={member}
            roles={roles}
            change={(role) => {
              saveMembers((list) =>
                list.map((entry) => (entry.person === member.person ? { ...entry, role } : entry)),
              );
              setNotice(`${member.person} is now ${withArticle(role)}.`);
            }}
            remove={() => setRemoving(member)}
          />
        ))}
      </List>
      <Notice>{notice}</Notice>
      {removing && (
        <RemoveMember
          person={removing.person}
          workspace={workspace.name}
          others={members.filter((entry) => entry.person !== removing.person)}
          close={() => setRemoving(undefined)}
          done={(heir) => {
            saveMembers((list) => list.filter((entry) => entry.person !== removing.person));
            setNotice(
              `${removing.person} no longer has access to ${workspace.name}. ${isYou(heir) ? "You have" : `${heir} has`} their records now.`,
            );
            setRemoving(undefined);
          }}
        />
      )}
    </Section>
  );
}

/** Who leaves also leaves records and mail in the CRM, and somebody has to say what becomes of it. */
function RemoveMember({
  person,
  workspace,
  others,
  close,
  done,
}: {
  person: string;
  workspace: string;
  others: Member[];
  close: () => void;
  done: (heir: string) => void;
}) {
  const { records, mails } = shareOf(useCrm(), person);
  const [heir, setHeir] = useState(others.find((entry) => isYou(entry.person))?.person ?? "");
  const [keep, setKeep] = useState<Leaves>("all");
  return (
    <Question
      title={`Remove ${person} from ${workspace}?`}
      text="They lose access at once, and their Google account is disconnected. Their account stays."
      action="Remove"
      destructive
      close={close}
      onConfirm={() => {
        leaver(person, heir, keep);
        done(heir);
      }}
    >
      {records > 0 && (
        <label className="flex flex-col gap-(--space-1-5)">
          <span className="font-medium">Their {records} records and open tasks go to</span>
          <Pick
            label="New owner"
            value={heir}
            onChange={setHeir}
            className="w-full"
            options={others.map((entry) => ({
              value: entry.person,
              label: isYou(entry.person) ? `${entry.person} (you)` : entry.person,
            }))}
          />
        </label>
      )}
      {mails > 0 && (
        <label className="flex flex-col gap-(--space-1-5)">
          <span className="font-medium">
            Their {mails} {mails === 1 ? "email" : "emails"} in the CRM
          </span>
          <Pick
            label="Their emails"
            value={keep}
            onChange={(next) => setKeep(next as Leaves)}
            className="w-full"
            options={[
              { value: "all", label: "Keep them as they are" },
              { value: "who", label: "Keep who, when and the subject" },
              { value: "nothing", label: "Take them out, and keep the dates" },
            ]}
          />
        </label>
      )}
    </Question>
  );
}

function MemberRow({
  member: { person, role },
  roles,
  change,
  remove,
}: {
  member: Member;
  /** What you may make them. Nobody changes the Owner, themselves, or a role above theirs. */
  roles: Role[];
  change: (role: Role) => void;
  remove: () => void;
}) {
  const { name, email } = personOf(person);
  const fixed = isYou(person) || !roles.includes(role);
  return (
    <ListRow
      inline={fixed}
      media={<ActorAvatar who={{ type: "person", name }} />}
      title={
        <>
          <span className="truncate">{name}</span>
          {isYou(person) && <span className="shrink-0 font-normal text-text-2">You</span>}
        </>
      }
      note={`${person}, ${email}`}
    >
      {fixed ? (
        <span className="text-text-2">{role}</span>
      ) : (
        <>
          <Pick
            label={`Role of ${person}`}
            value={role}
            onChange={(next) => change(next as Role)}
            options={roles.map((value) => ({ value, label: value }))}
            className="min-w-26"
          />
          <Button
            variant="ghost"
            size="sm"
            className="flex-none! text-text-2"
            aria-label={`Remove ${person}`}
            onClick={remove}
          >
            Remove
          </Button>
        </>
      )}
    </ListRow>
  );
}

// ---------------------------------------------------------------- invitations

const describe = ({ state, detail }: Invitation) =>
  state === "open"
    ? `Works until ${detail}`
    : state === "accepted"
      ? `Accepted by ${detail}`
      : state === "expired"
        ? `Expired ${detail}`
        : "Revoked";

export function InvitationsSection() {
  const invitations = useInvitations();
  const [inviting, setInviting] = useState<{ earlier?: Invitation }>();
  const [revoking, setRevoking] = useState<Invitation>();
  return (
    <Section
      title="Invitations"
      action={
        <Button variant="outline" onClick={() => setInviting({})}>
          Invite a teammate
        </Button>
      }
    >
      {invitations.length === 0 ? (
        <Nothing>Nobody is invited yet.</Nothing>
      ) : (
        <List label="Invitations">
          {invitations.map((invitation) => {
            const label = `${invitation.role} invitation by ${invitation.by}`;
            const open = invitation.state === "open";
            return (
              <ListRow
                key={invitation.id}
                title={
                  <span>
                    {invitation.role}{" "}
                    <span className="font-normal text-text-2">invited by {invitation.by}</span>
                  </span>
                }
                note={describe(invitation)}
              >
                {(open || invitation.state === "expired") && (
                  <>
                    <Button
                      variant="outline"
                      aria-label={`New link for ${label}`}
                      onClick={() => setInviting({ earlier: invitation })}
                    >
                      New link
                    </Button>
                    {open && (
                      <Button
                        variant="ghost"
                        aria-label={`Revoke ${label}`}
                        onClick={() => setRevoking(invitation)}
                      >
                        Revoke
                      </Button>
                    )}
                  </>
                )}
              </ListRow>
            );
          })}
        </List>
      )}
      {inviting && <InviteWindow {...inviting} close={() => setInviting(undefined)} />}
      {revoking && (
        <Question
          title="Revoke this invitation?"
          text="The link stops working at once."
          action="Revoke"
          destructive
          close={() => setRevoking(undefined)}
          onConfirm={() => {
            revokeInvitation(revoking.id);
            setRevoking(undefined);
          }}
        />
      )}
    </Section>
  );
}

/** Planned: how people come in by themselves, apart from invitations. */
export function JoiningSection() {
  return (
    <Section title="Joining">
      <List>
        <SettingRow id="members-default" label="Invitations start as">
          <Pick
            id="members-default"
            defaultValue="Editor"
            options={["Admin", "Editor", "Viewer"].map((value) => ({ value, label: value }))}
          />
        </SettingRow>
        <SettingRow id="members-who" label="Who may invite">
          <Pick
            id="members-who"
            options={[
              { value: "admins", label: "Owner and Admins" },
              { value: "editors", label: "Editors too" },
            ]}
          />
        </SettingRow>
      </List>
    </Section>
  );
}

// ---------------------------------------------------------------- ownership

export function OwnershipSection() {
  const { workspace } = useWorkspace();
  const role = useRole();
  const members = useMembers();
  const others = members.filter((member) => !isYou(member.person));
  const [asking, setAsking] = useState<"transfer" | "leave" | "delete">();
  const [notice, setNotice] = useState("");
  const [heir, setHeir] = useState("");
  const [typed, setTyped] = useState("");
  const [wrong, setWrong] = useState(false);
  const owner = role === "Owner";
  const alone = others.length === 0;
  const { name } = workspace;
  const close = () => {
    setAsking(undefined);
    setHeir("");
    setTyped("");
    setWrong(false);
  };
  /** The prototype keeps the workspace, and only takes you somewhere else. */
  const away = (what: string) => {
    const next = WORKSPACES.find((entry) => entry.id !== workspace.id);
    close();
    closeSettings();
    if (next) switchWorkspace(next.id);
    toast(what, { description: "The prototype keeps the workspace in your list." });
  };
  return (
    <Section title={owner ? "Ownership" : "Your membership"}>
      <List>
        {owner && (
          <ListRow
            title="Transfer ownership"
            description={
              alone
                ? "Nobody else is a member yet. Invite someone first."
                : "Someone else becomes the Owner, and you become an Admin."
            }
          >
            {!alone && (
              <Button variant="outline" onClick={() => setAsking("transfer")}>
                Transfer…
              </Button>
            )}
          </ListRow>
        )}
        <ListRow
          title="Leave this workspace"
          description={
            !owner
              ? "Everyone else keeps working."
              : alone
                ? "You’re the only member, so you can only delete it."
                : "A workspace needs an Owner, so transfer ownership first."
          }
        >
          {!owner && (
            <Button variant="outline" onClick={() => setAsking("leave")}>
              Leave…
            </Button>
          )}
        </ListRow>
        {owner && (
          <ListRow title="Delete this workspace" description="It’s gone for everyone, for good.">
            <Button variant="outline" onClick={() => setAsking("delete")}>
              Delete…
            </Button>
          </ListRow>
        )}
      </List>
      <Notice>{notice}</Notice>
      {asking === "transfer" && (
        <Question
          title={`Transfer ownership of ${name}?`}
          text="You become an Admin, and only the new Owner can give ownership back."
          action="Transfer ownership"
          disabled={!heir}
          close={close}
          onConfirm={() => {
            setNotice(`${heir} is now the Owner, and you are an Admin.`);
            saveMembers((list) =>
              list.map((entry) =>
                entry.person === heir
                  ? { ...entry, role: "Owner" }
                  : isYou(entry.person)
                    ? { ...entry, role: "Admin" }
                    : entry,
              ),
            );
            setTweak("role", "admin");
            close();
          }}
        >
          <div className="flex flex-col gap-(--space-1-5)">
            <span className="font-medium">New Owner</span>
            <Pick
              label="New Owner"
              value={heir}
              onChange={setHeir}
              className="w-full"
              options={[
                { value: "", label: "Choose a member" },
                ...others.map(({ person, role: now }) => ({
                  value: person,
                  label: `${person}, ${now}`,
                })),
              ]}
            />
          </div>
        </Question>
      )}
      {asking === "leave" && (
        <Question
          title={`Leave ${name}?`}
          text="You lose access at once, and need a new invitation to come back. Your own rail is deleted, and blocks you added stay for the others."
          action="Leave"
          destructive
          close={close}
          onConfirm={() => away(`You left ${name}`)}
        />
      )}
      {asking === "delete" && (
        <Question
          title={`Delete ${name}?`}
          text={`This deletes all its blocks and open invitations, and ${alone ? "nobody" : `none of its ${String(members.length)} members`} can open it any more. It can’t be undone. The apps themselves and everyone’s accounts stay.`}
          action="Delete workspace"
          destructive
          close={close}
          onConfirm={() => {
            if (typed.trim() === name) away(`${name} is deleted`);
            else setWrong(true);
          }}
        >
          <TextField
            label={`Type “${name}” to confirm`}
            value={typed}
            onChange={(next) => {
              setTyped(next);
              setWrong(false);
            }}
            error={wrong && "This isn’t the name of the workspace."}
          />
        </Question>
      )}
    </Section>
  );
}
