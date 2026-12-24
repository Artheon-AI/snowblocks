// PROTOTYPE ONLY. Settings, scope "Instance": for the admins of the instance the current
// workspace runs on.
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ME, PEOPLE, WORKSPACES } from "../data";
import { openOverlay, switchWorkspace, useWorkspace } from "../nav";
import { useAdministrator } from "../shared/address";
import { ActorAvatar, WorkspaceAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { Progress, ProgressLabel, ProgressValue } from "../ui/progress";
import { Switch } from "../ui/switch";
import { Facts, List, ListRow, Pick, Rows, Section, SettingRow, Status } from "./settings-parts";

// ---------------------------------------------------------------- overview

export function OverviewPage() {
  const { instance } = useWorkspace();
  const administrator = useAdministrator();
  const local = instance.kind === "local";
  return (
    <>
      <Section title="This instance">
        <Facts
          rows={[
            ["Name", instance.name],
            ["Address", local ? "Only this computer" : instance.host],
            ["Version", instance.version],
          ]}
        />
      </Section>

      {administrator && (
        <>
          <Section title="Health">
            <List>
              <ListRow inline title="Database">
                <Status tone="success">Healthy</Status>
              </ListRow>
              <ListRow inline title="Background work">
                <Status tone="success">Healthy</Status>
              </ListRow>
              <ListRow inline title="Snowblocks MCP">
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
      )}
    </>
  );
}

// ---------------------------------------------------------------- user accounts

const ADMINS = ["mara", "priya"];

const ACCOUNT_ROLES = [
  { value: "admin", label: "Instance admin" },
  { value: "user", label: "User" },
];

export function AccountsPage() {
  const { instance } = useWorkspace();
  const people = instance.kind === "local" ? [ME] : PEOPLE;
  const [links, setLinks] = useState<string[]>([]);
  return (
    <>
      <Section
        title={`${String(people.length)} user ${people.length === 1 ? "account" : "accounts"}`}
      >
        <List>
          {people.map((person) => {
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
                description={
                  links.includes(person.id) ? "Password link works until tomorrow" : person.email
                }
              >
                {!ADMINS.includes(person.id) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setLinks([...links, person.id]);
                      toast("Password link copied", {
                        description: `Send it only to ${person.name}. It works once, for 24 hours.`,
                      });
                    }}
                  >
                    {links.includes(person.id) ? "New password link" : "Make password link"}
                  </Button>
                )}
                <Pick
                  size="sm"
                  label={`Instance role of ${person.name}`}
                  defaultValue={ADMINS.includes(person.id) ? "admin" : "user"}
                  options={ACCOUNT_ROLES}
                  disabled={you}
                />
              </ListRow>
            );
          })}
        </List>
      </Section>

      <Section title="Getting an account">
        <Rows>
          <SettingRow id="accounts-how" label="New accounts">
            <Pick
              id="accounts-how"
              options={[
                { value: "invite", label: "By invite only" },
                { value: "domain", label: "Anyone at tidewater.example" },
              ]}
            />
          </SettingRow>
          <SettingRow inline id="accounts-2fa" label="Require two-step sign-in">
            <Switch id="accounts-2fa" />
          </SettingRow>
          <SettingRow inline id="accounts-agents" label="Let people connect their own agents">
            <Switch id="accounts-agents" defaultChecked />
          </SettingRow>
        </Rows>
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
              description={`${String(workspace.members)} ${workspace.members === 1 ? "member" : "members"}, ${WORKSPACE_SIZE[workspace.id] ?? "0.1 GB"}`}
            >
              {workspace.id === current.id ? (
                <span className="text-sm text-muted-foreground">Open now</span>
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
        <Rows>
          <SettingRow id="workspaces-who" label="Workspaces are created by">
            <Pick
              id="workspaces-who"
              options={[
                { value: "admins", label: "Instance admins" },
                { value: "anyone", label: "Anyone with an account" },
              ]}
            />
          </SettingRow>
        </Rows>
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
        <Rows>
          <SettingRow inline label={`Snowblocks ${instance.version}`} description="Up to date">
            <Button
              variant="outline"
              size="sm"
              onClick={() => toast("No newer version", { description: "Checked just now." })}
            >
              Check now
            </Button>
          </SettingRow>
          <SettingRow inline id="updates-auto" label="Install updates automatically">
            <Switch id="updates-auto" checked={auto} onCheckedChange={setAuto} />
          </SettingRow>
          <SettingRow id="updates-when" label="Update window">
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
        </Rows>
      </Section>

      <Section
        title="Backups"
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
        <Rows>
          <SettingRow
            inline
            label="Last backup"
            description={local ? "Today 02:30, 0.3 GB" : "Today 02:30, 1.7 GB"}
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
            inline
            label="Second copy"
            description={local ? "None" : "backups.tidewater.example"}
          >
            <Button variant="outline" size="sm">
              {local ? "Add a destination" : "Change"}
            </Button>
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}
