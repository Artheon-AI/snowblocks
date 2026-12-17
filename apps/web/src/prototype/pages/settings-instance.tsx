// PROTOTYPE ONLY. Settings, scope "Instance": for the admins of the instance the current
// workspace runs on.
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ME, PEOPLE, WORKSPACES } from "../data";
import { openOverlay, switchWorkspace, useWorkspace } from "../nav";
import { ActorAvatar, WorkspaceAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { FieldGroup } from "../ui/field";
import { Progress, ProgressLabel, ProgressValue } from "../ui/progress";
import { Switch } from "../ui/switch";
import { List, ListRow, Pick, Section, SettingRow, Status } from "./settings-parts";

function Facts({ rows }: { rows: [label: string, value: React.ReactNode][] }) {
  return (
    <dl className="flex flex-col divide-y border-y">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-h-10 items-center justify-between gap-6 py-2">
          <dt className="shrink-0 text-muted-foreground">{label}</dt>
          <dd className="min-w-0 text-right">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

// ---------------------------------------------------------------- overview

export function OverviewPage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  const workspaces = WORKSPACES.filter((workspace) => workspace.instance === instance.id).length;
  return (
    <>
      <Section title="This instance">
        <Facts
          rows={[
            ["Name", instance.name],
            ["Address", local ? "localhost, reachable only from this computer" : instance.host],
            ["Version", `Snowblocks ${instance.version}, up to date`],
            [
              "Runs on",
              local
                ? "This computer, started with the desktop client"
                : "A server your company hosts, in Frankfurt",
            ],
            [
              "Holds",
              `${String(workspaces)} ${workspaces === 1 ? "workspace" : "workspaces"}, ${local ? "1 user account" : `${String(PEOPLE.length)} user accounts`}`,
            ],
          ]}
        />
      </Section>

      <Section title="Health" description="Checked a minute ago.">
        <List>
          <ListRow inline title="Database" description="Answers in 4 ms.">
            <Status tone="success">Healthy</Status>
          </ListRow>
          <ListRow
            inline
            title="Background work"
            description="Automations, imports and sync. Nothing is waiting."
          >
            <Status tone="success">Healthy</Status>
          </ListRow>
          <ListRow
            inline
            title="Outgoing email"
            description={
              local
                ? "Not set up. Invites and summaries are not sent from this computer."
                : "Sent through your own mail server, mail.tidewater.example."
            }
          >
            {local ? (
              <Status tone="muted">Not set up</Status>
            ) : (
              <Status tone="success">Healthy</Status>
            )}
          </ListRow>
          <ListRow
            inline
            title="Snowblocks MCP"
            description="The door your agents use. 1 agent connected in the last hour."
          >
            <Status tone="success">Healthy</Status>
          </ListRow>
        </List>
      </Section>

      <Section title="Storage">
        <Progress value={local ? 3 : 31} className="gap-2">
          <ProgressLabel className="font-normal">
            {local ? "1.2 GB of 40 GB on this disk" : "12.4 GB of 40 GB"}
          </ProgressLabel>
          <ProgressValue />
        </Progress>
        <Facts
          rows={
            local
              ? [
                  ["Records and files", "0.9 GB"],
                  ["Backups kept here", "0.3 GB"],
                ]
              : [
                  ["Records", "2.1 GB"],
                  ["Files and attachments", "8.6 GB"],
                  ["Backups kept here", "1.7 GB"],
                ]
          }
        />
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- user accounts

const ACCOUNT_FACTS: Record<string, { admin: boolean; workspaces: string; seen: string }> = {
  mara: { admin: true, workspaces: "2 workspaces", seen: "Active now" },
  jonas: { admin: false, workspaces: "1 workspace", seen: "Active 20 min ago" },
  priya: { admin: true, workspaces: "1 workspace", seen: "Active yesterday" },
  teo: { admin: false, workspaces: "1 workspace", seen: "Active 3 days ago" },
};

const ACCOUNT_ROLES = [
  { value: "admin", label: "Instance admin" },
  { value: "user", label: "User" },
];

export function AccountsPage() {
  const { instance } = useWorkspace();
  const people = instance.kind === "local" ? [ME] : PEOPLE;
  return (
    <>
      <Section
        title={`${String(people.length)} user ${people.length === 1 ? "account" : "accounts"}`}
        description="A user account is one person's identity on this instance. It can belong to several workspaces here."
      >
        <List>
          {people.map((person) => {
            const facts = ACCOUNT_FACTS[person.id];
            const you = person.id === ME.id;
            return (
              <ListRow
                key={person.id}
                media={<ActorAvatar who={{ type: "person", name: person.name }} />}
                title={
                  <>
                    <span className="truncate">{person.name}</span>
                    {you && <span className="font-normal text-muted-foreground">You</span>}
                  </>
                }
                description={`${instance.kind === "local" ? "Local account" : person.email}, ${facts?.workspaces ?? "1 workspace"}. ${facts?.seen ?? ""}`}
              >
                <Pick
                  size="sm"
                  label={`Instance role of ${person.name}`}
                  defaultValue={facts?.admin ? "admin" : "user"}
                  options={ACCOUNT_ROLES}
                  disabled={you}
                />
              </ListRow>
            );
          })}
        </List>
      </Section>

      <Section title="Getting an account">
        <FieldGroup className="gap-0 divide-y border-y">
          <SettingRow
            id="accounts-how"
            label="New accounts"
            description="An invite to a workspace creates the account when the person accepts."
          >
            <Pick
              id="accounts-how"
              options={[
                { value: "invite", label: "By invite only" },
                { value: "domain", label: "Anyone at tidewater.example" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="accounts-2fa"
            label="Require two-step sign-in"
            description="People without it set it up the next time they sign in."
          >
            <Switch id="accounts-2fa" />
          </SettingRow>
          <SettingRow
            inline
            id="accounts-agents"
            label="Let people connect their own agents"
            description="Through Snowblocks MCP. Each agent acts as its person and never gets more access than they have."
          >
            <Switch id="accounts-agents" defaultChecked />
          </SettingRow>
        </FieldGroup>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- workspaces

const WORKSPACE_SIZE: Record<string, string> = {
  labs: "9.8 GB",
  advisory: "2.6 GB",
  sandbox: "0.9 GB",
};

export function WorkspacesPage() {
  const { instance, workspace: current } = useWorkspace();
  const workspaces = WORKSPACES.filter((workspace) => workspace.instance === instance.id);
  return (
    <>
      <Section
        title={`${String(workspaces.length)} ${workspaces.length === 1 ? "workspace" : "workspaces"} on ${instance.host}`}
        description="Each workspace has its own members, data, blocks and automations. Nothing is shared between them."
        action={
          <Button size="sm" onClick={() => openOverlay("new-workspace")}>
            <Plus data-icon="inline-start" />
            New workspace
          </Button>
        }
      >
        <List>
          {workspaces.map((workspace) => (
            <ListRow
              inline
              key={workspace.id}
              media={
                <WorkspaceAvatar
                  workspace={workspace}
                  size="lg"
                  className="size-8 rounded-lg text-xs"
                />
              }
              title={workspace.name}
              description={`${String(workspace.members)} ${workspace.members === 1 ? "member" : "members"}, ${WORKSPACE_SIZE[workspace.id] ?? "0.1 GB"}. Owner: ${ME.name}.`}
            >
              {workspace.id === current.id ? (
                <span className="text-[13px] text-muted-foreground">Open now</span>
              ) : (
                <Button variant="ghost" size="sm" onClick={() => switchWorkspace(workspace.id)}>
                  Open
                </Button>
              )}
            </ListRow>
          ))}
        </List>
      </Section>

      <Section title="Creating workspaces">
        <FieldGroup className="gap-0 divide-y border-y">
          <SettingRow
            id="workspaces-who"
            label="Workspaces are created by"
            description="Whoever creates a workspace becomes its owner."
          >
            <Pick
              id="workspaces-who"
              options={[
                { value: "admins", label: "Instance admins" },
                { value: "anyone", label: "Anyone with an account" },
              ]}
            />
          </SettingRow>
        </FieldGroup>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- updates and backups

export function UpdatesPage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  const [auto, setAuto] = useState(true);
  const [backing, setBacking] = useState(false);
  return (
    <>
      <Section title="Updates">
        <FieldGroup className="gap-0 divide-y border-y">
          <SettingRow
            label={`Snowblocks ${instance.version}`}
            description="Up to date. Updated from 1.0.2 on Monday at 03:00."
          >
            <Button
              variant="outline"
              size="sm"
              onClick={() => toast("No newer version", { description: "Checked just now." })}
            >
              Check now
            </Button>
          </SettingRow>
          <SettingRow
            inline
            id="updates-auto"
            label="Install updates automatically"
            description="Admins get an Inbox item after each update."
          >
            <Switch id="updates-auto" checked={auto} onCheckedChange={setAuto} />
          </SettingRow>
          <SettingRow
            id="updates-when"
            label="Update window"
            description="The instance is unavailable for about a minute."
          >
            <Pick
              id="updates-when"
              disabled={!auto}
              options={[
                { value: "night", label: "Nights, 03:00" },
                { value: "weekend", label: "Sunday, 03:00" },
              ]}
            />
          </SettingRow>
          <SettingRow id="updates-channel" label="Releases">
            <Pick
              id="updates-channel"
              options={[
                { value: "stable", label: "Stable" },
                { value: "early", label: "Early" },
              ]}
            />
          </SettingRow>
        </FieldGroup>
      </Section>

      <Section
        title="Backups"
        description="A backup holds every workspace on this instance. Data in external apps stays with their vendors and is not included."
        action={
          <Button
            variant="outline"
            size="sm"
            disabled={backing}
            onClick={() => {
              setBacking(true);
              toast("Backup started", { description: "It usually takes about two minutes." });
            }}
          >
            {backing ? "Backing up" : "Back up now"}
          </Button>
        }
      >
        <FieldGroup className="gap-0 divide-y border-y">
          <SettingRow
            label="Last backup"
            description={
              local
                ? "Today 02:30, 0.3 GB, to this disk."
                : "Today 02:30, 1.7 GB. It was checked by restoring it."
            }
          >
            <Status tone="success">Complete</Status>
          </SettingRow>
          <SettingRow id="backup-when" label="Schedule">
            <Pick
              id="backup-when"
              options={[
                { value: "night", label: "Every night, 02:30" },
                { value: "week", label: "Every Sunday, 02:30" },
                { value: "off", label: "Off" },
              ]}
            />
          </SettingRow>
          <SettingRow id="backup-keep" label="Keep">
            <Pick
              id="backup-keep"
              defaultValue="30"
              options={[
                { value: "7", label: "7 days" },
                { value: "30", label: "30 days" },
                { value: "90", label: "90 days" },
              ]}
            />
          </SettingRow>
          <SettingRow
            label="Second copy"
            description={
              local
                ? "None. Backups stay on this computer."
                : "Encrypted, to storage you own at backups.tidewater.example."
            }
          >
            <Button variant="outline" size="sm">
              {local ? "Add a destination" : "Change"}
            </Button>
          </SettingRow>
        </FieldGroup>
      </Section>
    </>
  );
}
