// PROTOTYPE ONLY. Settings, scope "Snowblocks instance": the installation the current workspace is
// on. Everyone sees what it is and its address. The rest is for its administrator.
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { WORKSPACES } from "../data";
import { openOverlay, switchWorkspace, useAdministrator, useWorkspace } from "../nav";
import { WorkspaceAvatar } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Progress, ProgressLabel, ProgressValue } from "../ui/progress";
import { Switch } from "../ui/switch";
import { AccountsSection } from "./settings-accounts";
import { AddressSection } from "./settings-address";
import {
  Facts,
  List,
  ListRow,
  Pick,
  Section,
  SettingRow,
  SettingsCard,
  Status,
} from "./settings-parts";
import { ThisMachineSection, VersionSection } from "./settings-version";

// ---------------------------------------------------------------- overview

/** What the live app has under Snowblocks instance, with its version and its administrators. */
export function OverviewPage() {
  const { instance } = useWorkspace();
  const administrator = useAdministrator();
  const desktop = useTweak("host") === "app";
  return (
    <>
      <Section title="Snowblocks instance" bare>
        <SettingsCard className="flex flex-wrap items-center justify-between gap-3 py-(--space-4)">
          <div>
            <p className="font-medium wrap-anywhere">
              {instance.kind === "local" ? "This machine" : instance.host}
            </p>
            <p className="text-text-2">
              {administrator ? "You’re an administrator" : "You have an account here"}
            </p>
          </div>
          {administrator && (
            <Button variant="outline" onClick={() => openOverlay("new-workspace")}>
              <Plus data-icon="inline-start" />
              New workspace
            </Button>
          )}
        </SettingsCard>
        {desktop && (
          <SettingsCard className="flex flex-wrap items-center justify-between gap-3 py-(--space-4)">
            <p className="font-medium">Connections</p>
            <Button variant="outline" onClick={() => openOverlay("entry/connections")}>
              Manage connections
            </Button>
          </SettingsCard>
        )}
      </Section>
      <AddressSection />
      {administrator && <VersionSection />}
      {administrator && <AccountsSection />}
      {administrator && desktop && instance.kind === "local" && <ThisMachineSection />}
    </>
  );
}

// ---------------------------------------------------------------- access

export function AccessPage() {
  return (
    <>
      <Section title="Getting an account">
        <List>
          <SettingRow id="accounts-how" label="New accounts">
            <Pick
              id="accounts-how"
              options={[
                { value: "invite", label: "By invitation only" },
                { value: "domain", label: "Anyone at tidewater.example" },
              ]}
            />
          </SettingRow>
          <SettingRow id="accounts-2fa" label="Require two-step sign-in">
            <Switch id="accounts-2fa" />
          </SettingRow>
        </List>
      </Section>
      <Section title="What people may do">
        <List>
          <SettingRow id="workspaces-who" label="Create workspaces">
            <Pick
              id="workspaces-who"
              options={[
                { value: "admins", label: "Administrators" },
                { value: "anyone", label: "Anyone with an account" },
              ]}
            />
          </SettingRow>
          <SettingRow id="accounts-agents" label="Connect their own agents">
            <Switch id="accounts-agents" defaultChecked />
          </SettingRow>
        </List>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- health and storage

export function HealthPage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  return (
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
        <Progress value={local ? 3 : 31} className="gap-2 border-b border-hair py-(--space-4)">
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
        title="Workspaces"
        action={
          <Button variant="outline" onClick={() => openOverlay("new-workspace")}>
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
              media={<WorkspaceAvatar workspace={workspace} />}
              title={workspace.name}
              note={`${String(workspace.members)} ${workspace.members === 1 ? "member" : "members"}, ${WORKSPACE_SIZE[workspace.id] ?? "0.1 GB"}`}
            >
              {workspace.id === current.id ? (
                <span className="text-text-2">Open now</span>
              ) : (
                <Button variant="ghost" onClick={() => switchWorkspace(workspace.id)}>
                  Open
                </Button>
              )}
            </ListRow>
          ))}
        </List>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- backups

export function BackupsPage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  const [backing, setBacking] = useState(false);
  return (
    <Section
      title="Backups"
      action={
        <Button
          variant="outline"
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
      <List>
        <SettingRow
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
        <SettingRow label="Second copy" description={local ? "None" : "backups.tidewater.example"}>
          <Button variant="outline">{local ? "Add a destination" : "Change"}</Button>
        </SettingRow>
      </List>
    </Section>
  );
}
