// PROTOTYPE ONLY. Settings, scope "Snowblocks instance": the installation the current workspace is
// on. Everyone sees what it is and its address. The rest is for its administrator.
import { Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { PEOPLE, WORKSPACES } from "../data";
import { openOverlay, switchWorkspace, useAdministrator, useWorkspace } from "../nav";
import { CopyLink, Question, TextField } from "../shared/form-window";
import { WorkspaceAvatar } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Progress, ProgressLabel, ProgressValue } from "../ui/progress";
import { Switch } from "../ui/switch";
import { isYou } from "./people";
import { AddressSection } from "./settings-address";
import {
  Facts,
  List,
  ListRow,
  originOf,
  Pick,
  Section,
  SettingRow,
  SettingsCard,
  Status,
} from "./settings-parts";

// ---------------------------------------------------------------- overview

/** Exactly what the live app has under Snowblocks instance. */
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
              {administrator ? "You’re the administrator" : "You have an account here"}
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
      {administrator && <AccountsSection />}
    </>
  );
}

// ---------------------------------------------------------------- accounts

function AccountsSection() {
  const { instance } = useWorkspace();
  const people = instance.kind === "local" ? PEOPLE.slice(0, 1) : PEOPLE;
  /** Until when a link works, by username. */
  const [links, setLinks] = useState<Record<string, string>>({});
  const [asking, setAsking] = useState<string>();
  const [password, setPassword] = useState("");
  /** The link that was just made. It is nowhere else, and gone with this window. */
  const [made, setMade] = useState<string>();
  const close = () => {
    setAsking(undefined);
    setPassword("");
  };
  return (
    <Section
      title="Accounts"
      text="If someone forgets their password, make them a link to set a new one."
      bare
    >
      <SettingsCard>
        {made && links[made] && (
          <div className="border-b border-hair py-(--space-3)">
            <CopyLink
              key={links[made]}
              link={`${originOf(instance)}/reset#4Hq8ZbT2mWx6RcK9vN3sLd7J`}
              label={`Link for ${made}`}
              hint="Send it only to them, because whoever has it can set the password. It works once, for 24 hours, and you won’t see it again."
              copied={`Copied. Send it only to ${made}.`}
              done={() => setMade(undefined)}
            />
          </div>
        )}
        <List label="Accounts">
          {people.map(({ id }) => {
            const until = links[id];
            const state = until
              ? `Link works until ${until}`
              : isYou(id)
                ? "Administrator"
                : undefined;
            return (
              <ListRow key={id} title={id} {...(state ? { note: state } : {})}>
                {!isYou(id) && (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      aria-label={`${until ? "New" : "Make"} link for ${id}`}
                      onClick={() => setAsking(id)}
                    >
                      {until ? "New link" : "Make link"}
                    </Button>
                    {until && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Cancel link for ${id}`}
                        onClick={() => {
                          setLinks((now) =>
                            Object.fromEntries(Object.entries(now).filter(([who]) => who !== id)),
                          );
                          setMade((now) => (now === id ? undefined : now));
                        }}
                      >
                        Cancel link
                      </Button>
                    )}
                  </>
                )}
              </ListRow>
            );
          })}
        </List>
      </SettingsCard>
      {asking && (
        <Question
          title={`Make a link for ${asking}?`}
          text={`They can set a new password with it within 24 hours.${links[asking] ? " The earlier link stops working at once." : ""}`}
          action="Make link"
          close={close}
          onConfirm={() => {
            if (!password) return;
            const until = new Date(Date.now() + 86_400_000).toLocaleString([], {
              dateStyle: "medium",
              timeStyle: "short",
            });
            setLinks((list) => ({ ...list, [asking]: until }));
            setMade(asking);
            close();
          }}
        >
          <TextField
            label="Your own password"
            type="password"
            value={password}
            onChange={setPassword}
            autoFocus
          />
        </Question>
      )}
    </Section>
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
      <Section title="Administrators">
        <List>
          {PEOPLE.slice(0, 1).map(({ id }) => (
            <ListRow
              key={id}
              inline
              title={
                <>
                  {id}
                  <span className="font-normal text-text-2">You</span>
                </>
              }
            >
              <Button
                variant="outline"
                onClick={() =>
                  toast("The prototype stops here", {
                    description: "A second administrator is planned.",
                  })
                }
              >
                Add another
              </Button>
            </ListRow>
          ))}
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

// ---------------------------------------------------------------- updates and backups

export function UpdatesPage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  const [auto, setAuto] = useState(true);
  const [backing, setBacking] = useState(false);
  return (
    <>
      <Section title="Updates">
        <List>
          <SettingRow label={`Snowblocks ${instance.version}`} description="Up to date">
            <Button
              variant="outline"
              onClick={() => toast("No newer version", { description: "Checked just now." })}
            >
              Check now
            </Button>
          </SettingRow>
          <SettingRow id="updates-auto" label="Install updates automatically">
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
        </List>
      </Section>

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
          <SettingRow
            label="Second copy"
            description={local ? "None" : "backups.tidewater.example"}
          >
            <Button variant="outline">{local ? "Add a destination" : "Change"}</Button>
          </SettingRow>
        </List>
      </Section>
    </>
  );
}
