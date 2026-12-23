// PROTOTYPE ONLY. Settings, scope "You": what follows the person on this instance.
import { ArrowRight, Laptop, Server } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ACTIVITY, AGENT, findRecord, INSTANCES, ME, WORKSPACES, type Instance } from "../data";
import {
  openOverlay,
  openSettings,
  setExternalDirect,
  useBlocks,
  useWorkspace,
  workspaceOf,
} from "../nav";
import { ActorAvatar, BlockIcon, WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { setTweak, useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Field, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput, InputGroupText } from "../ui/input-group";
import { Kbd, KbdGroup } from "../ui/kbd";
import { Switch } from "../ui/switch";
import {
  List,
  ListRow,
  McpSettings,
  Pick,
  Rows,
  Section,
  Segmented,
  SettingRow,
  Status,
} from "./settings-parts";

// ---------------------------------------------------------------- profile

export function ProfilePage() {
  const { instance } = useWorkspace();
  const local = instance.kind === "local";
  return (
    <>
      <Section
        title="Your details"
        save="Shown next to your name in every workspace on this instance."
      >
        <Rows>
          <SettingRow label="Photo" description="Square, at least 256 pixels.">
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-full bg-(--wash-on) text-sm font-medium"
            >
              {instance.account.initials}
            </span>
            <Button variant="outline" size="sm">
              Upload a photo
            </Button>
            <Button variant="ghost" size="sm">
              Remove
            </Button>
          </SettingRow>
          <SettingRow wide id="profile-name" label="Name">
            <Input id="profile-name" defaultValue={instance.account.name} autoComplete="off" />
          </SettingRow>
          <SettingRow
            wide
            id="profile-title"
            label="Title"
            description="Shown next to your name in every workspace on this instance."
          >
            <Input id="profile-title" defaultValue={ME.role} autoComplete="off" />
          </SettingRow>
          <SettingRow
            wide
            id="profile-email"
            label="Email"
            description={
              local
                ? "A local account needs no sign-in."
                : `You sign in to ${instance.host} with this address. Other instances have their own account.`
            }
          >
            <Input
              id="profile-email"
              readOnly
              value={local ? "No email, this account lives here" : instance.account.email}
            />
          </SettingRow>
          <SettingRow id="profile-zone" label="Time zone">
            <Pick
              id="profile-zone"
              defaultValue="ams"
              options={[
                { value: "lis", label: "Lisbon, 09:42" },
                { value: "ams", label: "Amsterdam, 10:42" },
                { value: "hel", label: "Helsinki, 11:42" },
              ]}
            />
          </SettingRow>
        </Rows>
      </Section>

      {!local && (
        <Section title="Sign-in">
          <Rows>
            <SettingRow inline label="Password" description="Last changed 4 months ago.">
              <Button variant="outline" size="sm">
                Change password
              </Button>
            </SettingRow>
            <SettingRow
              inline
              id="profile-2fa"
              label="Two-step sign-in"
              description="Ask for a code from your authenticator app on a new device."
            >
              <Switch id="profile-2fa" defaultChecked />
            </SettingRow>
            <SettingRow
              inline
              label="Signed in on 2 devices"
              description="This computer, and a phone last used yesterday."
            >
              <Button variant="outline" size="sm">
                Sign out the others
              </Button>
            </SettingRow>
          </Rows>
        </Section>
      )}
    </>
  );
}

// ---------------------------------------------------------------- preferences

export function PreferencesPage() {
  const theme = useTweak("theme");
  const look = useTweak("look");
  const externalDirect = useProto((s) => s.externalDirect);
  return (
    <>
      <Section title="Appearance">
        <Rows>
          <SettingRow label="Theme" description="Applies to this client.">
            <Segmented
              label="Theme"
              value={theme === "dark" ? "dark" : "light"}
              onChange={(next) => setTweak("theme", next)}
              options={[
                { value: "light", label: "Light" },
                { value: "dark", label: "Dark" },
              ]}
            />
          </SettingRow>
          <SettingRow
            label="Look on this device"
            description="Compact fits more on the screen. A phone stays the same."
          >
            <Segmented
              label="Look on this device"
              value={look === "compact" ? "compact" : "default"}
              onChange={(next) => setTweak("look", next)}
              options={[
                { value: "default", label: "Default" },
                { value: "compact", label: "Compact" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="pref-motion"
            label="Reduce motion"
            description="Skip transitions when panels open and close."
          >
            <Switch id="pref-motion" />
          </SettingRow>
        </Rows>
      </Section>

      <Section title="Starting and opening">
        <Rows>
          <SettingRow
            id="pref-start"
            label="Start page"
            description="What you see when you open Snowblocks or switch workspace."
          >
            <Pick
              id="pref-start"
              defaultValue="resume"
              options={[
                { value: "home", label: "Home" },
                { value: "inbox", label: "Inbox" },
                { value: "resume", label: "Where I left off" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="pref-external-direct"
            label="Open external blocks straight away"
            description="A click on Stripe or Notion in the rail opens the app at once. When this is off, the click selects the block and you open the app from its page."
          >
            <Switch
              id="pref-external-direct"
              checked={externalDirect}
              onCheckedChange={(next) => setExternalDirect(next)}
            />
          </SettingRow>
          <SettingRow
            inline
            id="pref-external"
            label="External blocks on a phone"
            description="Open the vendor's own app when it is installed, otherwise the browser."
          >
            <Switch id="pref-external" defaultChecked />
          </SettingRow>
        </Rows>
      </Section>

      <Section title="Language and dates">
        <Rows>
          <SettingRow id="pref-language" label="Language">
            <Pick
              id="pref-language"
              options={[
                { value: "en", label: "English" },
                { value: "nl", label: "Nederlands" },
                { value: "de", label: "Deutsch" },
              ]}
            />
          </SettingRow>
          <SettingRow id="pref-week" label="Week starts on">
            <Pick
              id="pref-week"
              options={[
                { value: "mon", label: "Monday" },
                { value: "sun", label: "Sunday" },
              ]}
            />
          </SettingRow>
          <SettingRow label="Time">
            <Segmented
              label="Time"
              defaultValue="24"
              options={[
                { value: "24", label: "14:30" },
                { value: "12", label: "2:30 pm" },
              ]}
            />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- notifications

const BLOCK_SENDS: Record<string, string> = {
  leads: "Finished imports and research",
  outreach: "Replies, bounces and paused sequences",
  crm: "Changes to records you own, and notes left for you",
  booking: "New, moved and cancelled meetings",
  content: "Comments on your drafts",
  advertising: "Budgets that run out",
  knowledge: "Mentions",
  projects: "Work assigned to you, and mentions",
  automations: "One summary per automation run",
};

const SEND_OPTIONS = [
  { value: "all", label: "Everything" },
  { value: "direct", label: "Only what names me" },
  { value: "none", label: "Nothing" },
];

export function NotificationsPage() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const senders = blocks.filter((block) => block.kind !== "external");
  return (
    <>
      <Section
        title="Needs you"
        description="Things that wait for you before work can go on. These always reach the Inbox."
      >
        <List>
          <ListRow
            inline
            title="Approvals and questions from automations"
            description="For example sending more than 20 emails at once."
          >
            <span className="text-sm text-muted-foreground">Always on</span>
          </ListRow>
          <ListRow
            inline
            title="Expired connections and sign-ins"
            description="For example when Stripe stops showing invoices on company records."
          >
            <span className="text-sm text-muted-foreground">Always on</span>
          </ListRow>
        </List>
      </Section>

      <Section
        title="From blocks"
        description={`What else each block in ${workspace.name} may put in your Inbox.`}
      >
        {senders.length === 0 ? (
          <List>
            <li className="py-(--space-3) text-muted-foreground">
              This workspace has no blocks that send anything yet.
            </li>
          </List>
        ) : (
          <List>
            {senders.map((block) => (
              <ListRow
                key={block.id}
                media={<BlockIcon block={block} variant="tile" size="sm" />}
                title={block.name}
                description={BLOCK_SENDS[block.id] ?? "Updates from this block"}
              >
                <Pick
                  size="sm"
                  label={`What ${block.name} sends`}
                  defaultValue={block.id === "leads" || block.id === "content" ? "direct" : "all"}
                  options={SEND_OPTIONS}
                />
              </ListRow>
            ))}
          </List>
        )}
      </Section>

      <Section title="Your agent">
        <List>
          <ListRow
            media={<ActorAvatar who={{ type: "agent", name: AGENT.name }} />}
            title={`${AGENT.name} never notifies you`}
            description="What your own agent changes shows on the record and in activity. It does not create Inbox items."
          >
            <Button variant="ghost" size="sm" onClick={() => openSettings("you/agents")}>
              Recent activity
              <ArrowRight data-icon="inline-end" />
            </Button>
          </ListRow>
        </List>
      </Section>

      <Section title="Outside Snowblocks">
        <Rows>
          <SettingRow
            inline
            id="notify-desktop"
            label="Desktop notifications"
            description="Only for things that need you."
          >
            <Switch id="notify-desktop" defaultChecked />
          </SettingRow>
          <SettingRow
            id="notify-email"
            label="Email summary"
            description="What you have not opened, in one email."
          >
            <Pick
              id="notify-email"
              defaultValue="daily"
              options={[
                { value: "off", label: "Off" },
                { value: "daily", label: "Every morning" },
                { value: "weekly", label: "Every Monday" },
              ]}
            />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- personal agents

const ACCESS_OPTIONS = [
  { value: "read", label: "Read" },
  { value: "change", label: "Read and change" },
  { value: "ask", label: "Ask first" },
];

const ACCESS_DEFAULT: Record<string, string> = {
  labs: "change",
  advisory: "ask",
  sandbox: "change",
};

export function AgentsPage() {
  const { instance } = useWorkspace();
  const [connected, setConnected] = useState(true);
  const here = WORKSPACES.filter((workspace) => workspace.instance === instance.id);
  const activity = ACTIVITY.filter((item) => item.who.type === "agent");
  return (
    <>
      <Section title="Connected">
        <List>
          {connected ? (
            <ListRow
              media={<ActorAvatar who={{ type: "agent", name: AGENT.name }} />}
              title={AGENT.name}
              description={`Connected ${AGENT.connected} through Snowblocks MCP. Last active ${AGENT.lastSeen}.`}
            >
              <Status tone="success">Connected</Status>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setConnected(false);
                  toast(`${AGENT.name} disconnected`, {
                    description: "It can no longer read or change anything here.",
                  });
                }}
              >
                Disconnect
              </Button>
            </ListRow>
          ) : (
            <ListRow
              title="No agent is connected"
              description="Copy the settings below into your agent to connect one."
            />
          )}
        </List>
      </Section>

      <Section
        title="What it may do"
        description="Set per workspace. With Ask first, the agent confirms each change with you in its own conversation before making it."
      >
        <List>
          {here.map((workspace) => (
            <ListRow
              key={workspace.id}
              media={<WorkspaceAvatar workspace={workspace} />}
              title={workspace.name}
              description={workspace.about}
            >
              <Pick
                size="sm"
                label={`What your agent may do in ${workspace.name}`}
                defaultValue={ACCESS_DEFAULT[workspace.id] ?? "read"}
                options={ACCESS_OPTIONS}
                disabled={!connected}
              />
            </ListRow>
          ))}
        </List>
      </Section>

      <Section
        title="Connect an agent"
        description="Paste these settings into your own agent, such as Claude Code or Codex. It signs in as you in the browser the first time it connects."
      >
        <McpSettings instance={instance} />
      </Section>

      <Section
        title="Recent agent activity"
        description="Across your workspaces on this instance. Nothing here was sent to your Inbox."
      >
        <List>
          {activity.map((item) => {
            const workspace = workspaceOf(item.ws);
            const record = item.record ? findRecord(item.ws, item.record) : undefined;
            return (
              <ListRow
                inline
                key={item.id}
                media={<ActorAvatar who={item.who} size="sm" />}
                title={
                  <span className="truncate font-normal">
                    <span className="font-medium">{item.who.name}</span> {item.text}
                  </span>
                }
                description={
                  <span className="flex flex-wrap items-center gap-x-1.5">
                    <WorkspaceAvatar workspace={workspace} size="xs" />
                    {workspace.name}
                    {record ? `, ${record.title}` : ""}
                  </span>
                }
              >
                <span className="text-sm text-muted-foreground tabular-nums">{item.when}</span>
              </ListRow>
            );
          })}
        </List>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- instances

function InstanceMark({ instance }: { instance: Instance }) {
  const Icon = instance.kind === "local" ? Laptop : Server;
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-lg border text-muted-foreground"
    >
      <Icon className="size-4" />
    </span>
  );
}

export function InstancesPage() {
  const { instance: current } = useWorkspace();
  const [address, setAddress] = useState("");
  return (
    <>
      <Section
        title="Connected instances"
        description="This client opens workspaces from each of them. Every instance has its own user account, workspaces and data."
      >
        <List>
          {INSTANCES.map((instance) => {
            const count = WORKSPACES.filter((entry) => entry.instance === instance.id).length;
            const signedOut = instance.status === "signed-out";
            return (
              <ListRow
                inline={!signedOut}
                key={instance.id}
                media={<InstanceMark instance={instance} />}
                title={
                  <>
                    <span className="truncate">{instance.name}</span>
                    {instance.id === current.id && <Badge variant="secondary">You are here</Badge>}
                  </>
                }
                description={
                  <>
                    {instance.host}, version {instance.version}
                    <br />
                    {signedOut ? "Was signed in as " : "Signed in as "}
                    {instance.kind === "local" ? "a local account" : instance.account.email}
                    {`, ${String(count)} ${count === 1 ? "workspace" : "workspaces"}`}
                  </>
                }
              >
                {signedOut ? (
                  <>
                    <Status tone="warning">Signed out</Status>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => openOverlay(`sign-in:${instance.id}`)}
                    >
                      Sign in again
                    </Button>
                  </>
                ) : (
                  <Status tone="success">Online</Status>
                )}
              </ListRow>
            );
          })}
        </List>
      </Section>

      <Section
        title="Connect another instance"
        description="Use the address your admin gave you, or the address of an instance you host yourself."
      >
        <form
          className="flex max-w-md flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (address.trim() === "") return;
            toast(`Opening the sign-in page of ${address.trim()}`, {
              description: "The prototype stops here.",
            });
            setAddress("");
          }}
        >
          <Field>
            <FieldLabel htmlFor="instance-address">Instance address</FieldLabel>
            <InputGroup>
              <InputGroupAddon>
                <InputGroupText>https://</InputGroupText>
              </InputGroupAddon>
              <InputGroupInput
                id="instance-address"
                placeholder="blocks.example"
                autoComplete="off"
                value={address}
                onChange={(event) => setAddress(event.target.value)}
              />
            </InputGroup>
          </Field>
          <Button type="submit" variant="outline">
            Connect
          </Button>
        </form>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- keyboard shortcuts

const SHORTCUTS: { group: string; rows: { label: string; keys: string[][] }[] }[] = [
  {
    group: "Anywhere",
    rows: [
      { label: "Search and commands", keys: [["⌘", "K"]] },
      { label: "Open or close settings", keys: [["⌘", ","]] },
      { label: "Close a peek or a dialog", keys: [["Esc"]] },
    ],
  },
  {
    group: "Go to",
    rows: [
      { label: "Home", keys: [["G"], ["H"]] },
      { label: "Inbox", keys: [["G"], ["I"]] },
    ],
  },
  {
    group: "Workspaces",
    rows: [
      { label: "Switch to the first workspace", keys: [["⌃", "1"]] },
      {
        label: "Switch to the second, third or fourth",
        keys: [
          ["⌃", "2"],
          ["⌃", "3"],
          ["⌃", "4"],
        ],
      },
    ],
  },
  {
    group: "Lists",
    rows: [
      { label: "Move down and up", keys: [["J"], ["K"]] },
      { label: "Open the selected record", keys: [["↵"]] },
      { label: "Open it in a side peek", keys: [["Space"]] },
    ],
  },
];

export function ShortcutsPage() {
  return (
    <>
      {SHORTCUTS.map(({ group, rows }) => (
        <Section key={group} title={group}>
          <List>
            {rows.map((row) => (
              <li
                key={row.label}
                className="flex min-h-(--line-h) flex-wrap items-center justify-between gap-x-4 gap-y-(--space-1-5) py-(--space-2)"
              >
                <span>{row.label}</span>
                <span className="flex items-center gap-2">
                  {row.keys.map((combo, index) => (
                    // oxlint-disable-next-line react/no-array-index-key
                    <span key={index} className="flex items-center gap-2">
                      {index > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {group === "Go to" ? "then" : "or"}
                        </span>
                      )}
                      <KbdGroup>
                        {combo.map((key) => (
                          <Kbd key={key}>{key}</Kbd>
                        ))}
                      </KbdGroup>
                    </span>
                  ))}
                </span>
              </li>
            ))}
          </List>
        </Section>
      ))}
    </>
  );
}
