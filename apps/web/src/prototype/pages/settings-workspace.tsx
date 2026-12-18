// PROTOTYPE ONLY. Settings, scope "Workspace": what belongs to the current workspace.
import { Ellipsis, GripVertical, Plus, UserPlus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { KIND_LABEL, ME, PEOPLE, type Block, type Person } from "../data";
import { go, groupBlocks, openOverlay, openSettings, useBlocks, useWorkspace } from "../nav";
import { ActorAvatar, BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { Textarea } from "../ui/textarea";
import { List, ListRow, Pick, Rows, Section, SettingRow, Status } from "./settings-parts";
import { reopenStart, useStart } from "./start-model";

// ---------------------------------------------------------------- general

export function GeneralPage() {
  const { workspace, instance } = useWorkspace();
  const soleOwner = workspace.role === "Owner";
  return (
    <>
      <Section
        title="Name and avatar"
        save="Shown in the workspace switcher and given to agents as context."
      >
        <Rows>
          <SettingRow label="Avatar" description="Tells this workspace apart from your others.">
            <WorkspaceAvatar workspace={workspace} size="lg" className="size-10 text-sm" />
            <Button variant="outline" size="sm">
              Upload an image
            </Button>
            <Button variant="ghost" size="sm">
              Change colour
            </Button>
          </SettingRow>
          <SettingRow wide id="ws-name" label="Name">
            <Input
              id="ws-name"
              key={workspace.id}
              defaultValue={workspace.name}
              autoComplete="off"
            />
          </SettingRow>
          <SettingRow
            wide
            id="ws-about"
            label="About"
            description="One or two lines. Shown in the workspace switcher and given to agents as context."
          >
            <Textarea id="ws-about" key={workspace.id} defaultValue={workspace.about} rows={3} />
          </SettingRow>
        </Rows>
      </Section>

      <GetStarted />

      <Section title="Where it lives">
        <List>
          <ListRow
            title={instance.name}
            description={`${instance.host}. The workspace and its data stay on this instance.`}
          >
            <Button variant="ghost" size="sm" onClick={() => openSettings("instance/overview")}>
              Instance settings
            </Button>
          </ListRow>
          <ListRow
            inline
            title="Your role"
            description="Owners can change every setting on these pages."
          >
            <span className="text-[13px] text-muted-foreground">{workspace.role}</span>
          </ListRow>
        </List>
      </Section>

      <Section title="Danger zone" tone="danger">
        <List>
          <ListRow
            title="Leave this workspace"
            description={
              soleOwner
                ? "You are the only owner. Make someone else an owner first."
                : "You lose access until someone invites you again."
            }
          >
            <Button variant="outline" size="sm" disabled={soleOwner}>
              Leave
            </Button>
          </ListRow>
          <ListRow
            title="Delete this workspace"
            description="Removes its blocks, records and automations for every member. External apps keep their own data."
          >
            <Button
              variant="destructive"
              size="sm"
              onClick={() =>
                toast("Nothing was deleted", {
                  description: "The prototype stops before the confirmation.",
                })
              }
            >
              Delete workspace
            </Button>
          </ListRow>
        </List>
      </Section>
    </>
  );
}

/** First-run onboarding can be brought back once it has been finished or skipped. */
function GetStarted() {
  const start = useStart();
  const onboarding = useTweak("onboarding");
  if (start.closed === null) return null;
  const target = onboarding === "home" ? "home" : "start";
  const reopenAndOpen = () => {
    reopenStart();
    go(target);
  };
  return (
    <Section title="Get started">
      <List>
        <ListRow
          title="First-run checklist"
          description={
            start.reopened
              ? onboarding === "home"
                ? "It is back on Home. What you had done is still ticked."
                : "It is back in your workspace. What you had done is still ticked."
              : start.closed === "skipped"
                ? "You skipped it. Bring it back to carry on where you stopped."
                : "You finished it. Bring it back to go through the steps again."
          }
        >
          {start.reopened ? (
            <>
              <Status tone="success">Showing</Status>
              <Button variant="ghost" size="sm" onClick={() => go(target)}>
                Open
              </Button>
            </>
          ) : (
            <Button variant="outline" size="sm" onClick={reopenAndOpen}>
              Show Get started again
            </Button>
          )}
        </ListRow>
      </List>
    </Section>
  );
}

// ---------------------------------------------------------------- members

const WORKSPACE_MEMBERS: Record<string, { person: string; role: string }[]> = {
  labs: [
    { person: "mara", role: "owner" },
    { person: "jonas", role: "admin" },
    { person: "priya", role: "member" },
  ],
  advisory: [
    { person: "mara", role: "owner" },
    { person: "teo", role: "member" },
  ],
  sandbox: [{ person: "mara", role: "owner" }],
};

const PENDING: Record<string, { email: string; role: string; sent: string }[]> = {
  labs: [{ email: "noor@tidewater.example", role: "Member", sent: "Invited 2 days ago by you" }],
};

const ROLE_OPTIONS = [
  { value: "owner", label: "Owner" },
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];

export function MembersPage() {
  const { workspace, instance } = useWorkspace();
  const members = (WORKSPACE_MEMBERS[workspace.id] ?? []).flatMap((entry) => {
    const person = PEOPLE.find((candidate) => candidate.id === entry.person);
    return person ? [{ person, role: entry.role }] : [];
  });
  const pending = PENDING[workspace.id] ?? [];
  return (
    <>
      <Section
        title={`${String(members.length)} ${members.length === 1 ? "member" : "members"}`}
        description="Admins manage members, blocks and connections. Members work in the blocks."
        action={
          <Button size="sm" onClick={() => openOverlay("invite")}>
            <UserPlus data-icon="inline-start" />
            Invite
          </Button>
        }
      >
        <List>
          {members.map(({ person, role }) => (
            <MemberRow key={person.id} person={person} role={role} />
          ))}
        </List>
      </Section>

      {pending.length > 0 && (
        <Section title="Invited, not joined yet">
          <List>
            {pending.map((invite) => (
              <ListRow
                key={invite.email}
                media={
                  <span
                    aria-hidden
                    className="grid size-7 shrink-0 place-items-center rounded-full border border-dashed text-[11px] text-muted-foreground"
                  >
                    {invite.email.charAt(0).toUpperCase()}
                  </span>
                }
                title={invite.email}
                description={`${invite.sent}, as ${invite.role}`}
              >
                <Button variant="ghost" size="sm">
                  Send again
                </Button>
                <Button variant="ghost" size="sm">
                  Withdraw
                </Button>
              </ListRow>
            ))}
          </List>
        </Section>
      )}

      <Section title="Joining">
        <Rows>
          <SettingRow
            id="members-default"
            label="New members join as"
            description={`Each of them also gets a user account on ${instance.host}.`}
          >
            <Pick id="members-default" defaultValue="member" options={ROLE_OPTIONS.slice(1)} />
          </SettingRow>
          <SettingRow
            inline
            id="members-invite"
            label="Members may invite people"
            description="When off, only owners and admins can."
          >
            <Switch id="members-invite" />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}

function MemberRow({ person, role }: { person: Person; role: string }) {
  const you = person.id === ME.id;
  return (
    <ListRow
      inline
      media={<ActorAvatar who={{ type: "person", name: person.name }} />}
      title={
        <>
          <span className="truncate">{person.name}</span>
          {you && <span className="font-normal text-muted-foreground">You</span>}
        </>
      }
      description={`${person.email}, ${person.role.toLowerCase()}`}
    >
      <Pick
        size="sm"
        label={`Role of ${person.name}`}
        defaultValue={role}
        options={ROLE_OPTIONS}
        disabled={you}
        className="min-w-28"
      />
    </ListRow>
  );
}

// ---------------------------------------------------------------- blocks

export function BlocksPage() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const groups = groupBlocks(blocks);
  const addButton = (
    <Button size="sm" onClick={() => openOverlay("catalogue")}>
      <Plus data-icon="inline-start" />
      Add a block
    </Button>
  );

  if (blocks.length === 0) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyTitle>{workspace.name} has no blocks yet</EmptyTitle>
          <EmptyDescription>
            A block is an app in this workspace: one that Snowblocks builds, a tool you already use,
            or one somebody built for you.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>{addButton}</EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <Section
        title={`${String(blocks.length)} ${blocks.length === 1 ? "block" : "blocks"} in ${String(groups.length)} ${groups.length === 1 ? "group" : "groups"}`}
        description="Drag to reorder or to move a block to another group. Groups only change how the navigation is arranged."
        action={addButton}
      >
        <div className="flex flex-col gap-5">
          {groups.map(({ group, blocks: members }) => (
            <div key={group} className="flex flex-col">
              <div className="flex h-8 items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{group}</span>
                <Button variant="ghost" size="xs" className="text-muted-foreground">
                  Rename
                </Button>
              </div>
              <List>
                {members.map((block) => (
                  <BlockRow key={block.id} block={block} />
                ))}
              </List>
            </div>
          ))}
        </div>
      </Section>
      <div>
        <Button variant="outline" size="sm">
          <Plus data-icon="inline-start" />
          New group
        </Button>
      </div>
    </>
  );
}

function BlockRow({ block }: { block: Block }) {
  return (
    <li className="flex min-h-11 items-center gap-2.5 py-1.5">
      <button
        type="button"
        aria-label={`Reorder ${block.name}`}
        className="grid size-6 shrink-0 cursor-grab place-items-center rounded-md text-muted-foreground/70 outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        <GripVertical className="size-4" />
      </button>
      <BlockIcon block={block} variant="tile" size="sm" />
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <span className="flex min-w-0 items-center gap-1 font-medium">
          <span className="truncate">{block.name}</span>
          {block.kind === "external" && <OpensOutside className="size-3 shrink-0" />}
        </span>
        <span className="hidden truncate text-[13px] text-muted-foreground @lg/settings:inline">
          {block.author ?? block.about}
        </span>
      </div>
      <Badge variant={block.kind === "native" ? "secondary" : "outline"} className="shrink-0">
        {KIND_LABEL[block.kind]}
      </Badge>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`More for ${block.name}`}
        className="text-muted-foreground"
      >
        <Ellipsis />
      </Button>
    </li>
  );
}

// ---------------------------------------------------------------- connections

type ConnectionStatus = NonNullable<Block["external"]>["status"];

export function ConnectionsPage() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const apps = blocks.filter((block) => block.kind === "external" && block.external);
  const [changed, setChanged] = useState<Record<string, ConnectionStatus>>({});

  if (apps.length === 0) {
    return (
      <Empty className="border border-dashed">
        <EmptyHeader>
          <EmptyTitle>No external blocks in {workspace.name}</EmptyTitle>
          <EmptyDescription>
            Add an app you already use as an external block. It opens in your browser, and a
            connection can bring its records into search.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button size="sm" onClick={() => openOverlay("catalogue")}>
            <Plus data-icon="inline-start" />
            Add a block
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <Section
        title="External apps"
        description="An external block opens outside Snowblocks whether or not it is connected. A connection only lets Snowblocks search its records and peek at them."
      >
        <List>
          {apps.map((block) => {
            const external = block.external;
            if (!external) return null;
            const status = changed[block.id] ?? external.status;
            const set = (next: ConnectionStatus, message: string) => {
              setChanged((current) => ({ ...current, [block.id]: next }));
              toast(message);
            };
            return (
              <ListRow
                key={block.id}
                className="items-start"
                media={<BlockIcon block={block} variant="tile" className="mt-0.5" />}
                title={
                  <>
                    <span className="truncate">{block.name}</span>
                    <span className="truncate font-normal text-muted-foreground">
                      {external.host}
                    </span>
                  </>
                }
                description={
                  <>
                    {status === "connected" &&
                      (external.suppliesData
                        ? `Used for search and peek of its records. Connected as ${external.account}.`
                        : `Connected as ${external.account}. ${block.name} does not share records with Snowblocks yet.`)}
                    {status === "expired" &&
                      `Access expired yesterday at 18:20. Its records are missing from search and from peeks until you reconnect.`}
                    {status === "not-connected" &&
                      "Would be used for search and peek of its records."}
                  </>
                }
              >
                {status === "connected" && (
                  <>
                    <Status tone="success">Connected</Status>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => set("not-connected", `${block.name} disconnected`)}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
                {status === "expired" && (
                  <>
                    <Status tone="danger">Expired</Status>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => set("connected", `${block.name} reconnected`)}
                    >
                      Reconnect
                    </Button>
                  </>
                )}
                {status === "not-connected" && (
                  <>
                    <Status tone="muted">Not connected</Status>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => set("connected", `${block.name} connected`)}
                    >
                      Connect
                    </Button>
                  </>
                )}
              </ListRow>
            );
          })}
        </List>
      </Section>

      <Section title="Who connects">
        <Rows>
          <SettingRow
            id="connections-who"
            label="Connections are made by"
            description="A connection uses the account of the person who made it, for everyone in the workspace."
          >
            <Pick
              id="connections-who"
              options={[
                { value: "admins", label: "Owners and admins" },
                { value: "anyone", label: "Any member" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="connections-agents"
            label="Agents can read connected records"
            description="Through Snowblocks MCP, within what each person allows their own agent."
          >
            <Switch id="connections-agents" defaultChecked />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- plugins

/** Plugins that extend a block instead of adding one. Synthetic. */
const EXTENSIONS: Record<
  string,
  { id: string; name: string; does: string; author: string; version: string }[]
> = {
  labs: [
    {
      id: "csv-mapper",
      name: "Column mapper",
      does: "Extends Leads with saved column mappings for imports.",
      author: "saltmarsh-tools",
      version: "1.1.0",
    },
  ],
};

export function PluginsPage() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const community = blocks.filter((block) => block.kind === "community");
  const extensions = EXTENSIONS[workspace.id] ?? [];
  const none = community.length === 0 && extensions.length === 0;
  return (
    <>
      <Section
        title="Installed"
        description="A plugin is a package from the community. It adds a community block or extends a block you have."
        action={
          <Button variant="outline" size="sm" onClick={() => openOverlay("catalogue")}>
            Browse the catalogue
          </Button>
        }
      >
        {none ? (
          <List>
            <li className="py-3 text-muted-foreground">
              No plugins are installed in {workspace.name}.
            </li>
          </List>
        ) : (
          <List>
            {community.map((block) => (
              <ListRow
                key={block.id}
                media={<BlockIcon block={block} variant="tile" />}
                title={
                  <>
                    <span className="truncate">{block.name}</span>
                    <Badge variant="outline">{KIND_LABEL[block.kind]}</Badge>
                  </>
                }
                description={`Adds the block ${block.name}. ${block.author ?? "Community plugin"}, version 0.4.2.`}
              >
                <Status tone="success">Up to date</Status>
                <Button variant="ghost" size="sm">
                  Remove
                </Button>
              </ListRow>
            ))}
            {extensions.map((plugin) => (
              <ListRow
                key={plugin.id}
                media={
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-lg border text-xs font-semibold text-muted-foreground"
                  >
                    {plugin.name.charAt(0)}
                  </span>
                }
                title={plugin.name}
                description={`${plugin.does} Community plugin by ${plugin.author}, version ${plugin.version}.`}
              >
                <Status tone="warning">Update to 1.2.0</Status>
                <Button variant="outline" size="sm">
                  Update
                </Button>
              </ListRow>
            ))}
          </List>
        )}
      </Section>

      <Section title="Installing">
        <Rows>
          <SettingRow
            id="plugins-who"
            label="Plugins are installed by"
            description="A plugin runs with the access of the workspace, so choose who decides."
          >
            <Pick
              id="plugins-who"
              options={[
                { value: "owners", label: "Owners" },
                { value: "admins", label: "Owners and admins" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="plugins-update"
            label="Update plugins automatically"
            description="Updates that ask for more access always wait for an owner."
          >
            <Switch id="plugins-update" />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}

// ---------------------------------------------------------------- automations

const HOURS = ["18:00", "19:00", "20:00", "21:00", "22:00", "06:00", "07:00", "08:00", "09:00"].map(
  (hour) => ({ value: hour, label: hour }),
);

export function AutomationsPage() {
  const [quiet, setQuiet] = useState(true);
  const [paused, setPaused] = useState(false);
  return (
    <>
      <Section
        title="Approvals"
        description="An automation that asks for a decision puts it under Needs you in the Inbox of whoever may approve."
      >
        <Rows>
          <SettingRow id="auto-approve" label="Who may approve">
            <Pick
              id="auto-approve"
              defaultValue="admins"
              options={[
                { value: "starter", label: "Whoever started it" },
                { value: "admins", label: "Owners and admins" },
                { value: "anyone", label: "Any member" },
              ]}
            />
          </SettingRow>
          <SettingRow
            id="auto-threshold"
            label="Ask before sending more than"
            description="Counts emails and messages in one run."
          >
            <Input
              id="auto-threshold"
              type="number"
              min={1}
              defaultValue={20}
              className="w-20 text-right tabular-nums"
            />
            <span className="text-muted-foreground">messages</span>
          </SettingRow>
          <SettingRow
            inline
            id="auto-outside"
            label="Ask before contacting anyone outside the workspace"
            description="For example a recap sent to a client after a meeting."
          >
            <Switch id="auto-outside" defaultChecked />
          </SettingRow>
        </Rows>
      </Section>

      <Section
        title="Quiet hours"
        description="During quiet hours automations keep preparing work but send nothing and ask nothing. Questions are waiting in the Inbox when the hours end."
      >
        <Rows>
          <SettingRow inline id="auto-quiet" label="Use quiet hours">
            <Switch id="auto-quiet" checked={quiet} onCheckedChange={setQuiet} />
          </SettingRow>
          <SettingRow label="From" description="In the workspace's time zone, Amsterdam.">
            <Pick
              size="sm"
              label="Quiet from"
              defaultValue="20:00"
              options={HOURS}
              disabled={!quiet}
              className="min-w-24"
            />
            <span className="text-muted-foreground">to</span>
            <Pick
              size="sm"
              label="Quiet until"
              defaultValue="07:00"
              options={HOURS}
              disabled={!quiet}
              className="min-w-24"
            />
          </SettingRow>
          <SettingRow inline id="auto-weekend" label="All of Saturday and Sunday">
            <Switch id="auto-weekend" defaultChecked disabled={!quiet} />
          </SettingRow>
        </Rows>
      </Section>

      <Section title="Stop everything">
        <Rows>
          <SettingRow
            inline
            id="auto-pause"
            label="Pause all automations"
            description={
              paused
                ? "Paused. Nothing runs on a schedule or an event until you turn this off."
                : "Running. Automations follow their schedules and events."
            }
          >
            <Switch id="auto-pause" checked={paused} onCheckedChange={setPaused} />
          </SettingRow>
        </Rows>
      </Section>
    </>
  );
}
