// PROTOTYPE ONLY. Settings, scope "Workspace": what belongs to the current workspace.
import { Ellipsis, GripVertical, Plus } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { KIND_LABEL, type Block } from "../data";
import {
  addressOf,
  groupBlocks,
  openOverlay,
  useBlocks,
  useManages,
  useRole,
  useWorkspace,
} from "../nav";
import { FormWindow, TextField } from "../shared/form-window";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import {
  List,
  ListRow,
  Nothing,
  Pick,
  Section,
  SettingRow,
  SettingsCard,
  Status,
} from "./settings-parts";
import { InvitationsSection, JoiningSection, OwnershipSection, TeamSection } from "./settings-team";
import { renameWorkspace } from "./start-model";

// ---------------------------------------------------------------- general

export function GeneralPage() {
  const { workspace } = useWorkspace();
  const role = useRole();
  const manages = useManages();
  const [renaming, setRenaming] = useState(false);
  return (
    <>
      <Section title="Workspace details">
        <List>
          <SettingRow label="Name">
            <span className="min-w-0 text-right font-medium wrap-anywhere">{workspace.name}</span>
            {manages && (
              <Button variant="outline" onClick={() => setRenaming(true)}>
                Rename
              </Button>
            )}
          </SettingRow>
          <SettingRow label="Your role">
            <span className="font-medium">{role}</span>
          </SettingRow>
          {manages && (
            <SettingRow label="Avatar">
              <WorkspaceAvatar workspace={workspace} />
              <Button variant="outline">Upload</Button>
            </SettingRow>
          )}
        </List>
      </Section>
      <TeamSection />
      {manages && <InvitationsSection />}
      {manages && <JoiningSection />}
      <OwnershipSection />
      {renaming && <Rename close={() => setRenaming(false)} />}
    </>
  );
}

function Rename({ close }: { close: () => void }) {
  const { workspace } = useWorkspace();
  const [name, setName] = useState(workspace.name);
  const [invalid, setInvalid] = useState(false);
  return (
    <FormWindow
      title="Rename workspace"
      description="Everyone in the workspace sees the new name."
      submit="Save"
      close={close}
      onSubmit={() => {
        const next = name.trim();
        if (!next || next.length > 100) return setInvalid(true);
        renameWorkspace(workspace.id, next);
        close();
      }}
    >
      <TextField
        label="Workspace name"
        value={name}
        onChange={(next) => {
          setName(next);
          setInvalid(false);
        }}
        error={invalid && "Use 1 to 100 characters."}
      />
    </FormWindow>
  );
}

// ---------------------------------------------------------------- blocks

export function BlocksPage() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const manages = useManages();
  const groups = groupBlocks(blocks);
  const addButton = (
    <Button variant="outline" onClick={() => openOverlay("catalogue")}>
      <Plus data-icon="inline-start" />
      Add a block
    </Button>
  );

  if (blocks.length === 0) {
    return (
      <Empty className="surface-card rounded-xl">
        <EmptyHeader>
          <EmptyTitle>{workspace.name} has no blocks yet</EmptyTitle>
          <EmptyDescription>
            {manages ? "Add one, and everyone here finds it." : "The Owner and Admins add them."}
          </EmptyDescription>
        </EmptyHeader>
        {manages && <EmptyContent>{addButton}</EmptyContent>}
      </Empty>
    );
  }

  return (
    <Section title="Blocks" bare {...(manages ? { action: addButton } : {})}>
      {groups.map(({ group, blocks: members }) => (
        <SettingsCard key={group}>
          <div className="flex min-h-(--item-h) items-center justify-between gap-2 border-b border-hair">
            <h3 className="font-medium">{group}</h3>
            {manages && (
              <Button variant="ghost" className="-mr-3" aria-label={`Rename the group ${group}`}>
                Rename
              </Button>
            )}
          </div>
          <List>
            {members.map((block) => (
              <BlockRow key={block.id} block={block} manages={manages} />
            ))}
          </List>
        </SettingsCard>
      ))}
      {manages && (
        <Button variant="outline" className="self-start">
          <Plus data-icon="inline-start" />
          New group
        </Button>
      )}
    </Section>
  );
}

function BlockRow({ block, manages }: { block: Block; manages: boolean }) {
  const external = block.kind === "external";
  return (
    <ListRow
      inline
      media={
        <span className="flex items-center gap-1">
          {manages && (
            <button
              type="button"
              aria-label={`Reorder ${block.name}`}
              className="-ml-1.5 grid size-6 cursor-grab place-items-center rounded-md text-icon hover:bg-(--wash-hover) hover:text-foreground [&_svg]:size-4"
            >
              <GripVertical />
            </button>
          )}
          <BlockIcon block={block} variant="tile" size="sm" />
        </span>
      }
      title={
        <>
          <span className="truncate">{block.name}</span>
          {external && <OpensOutside className="size-3 shrink-0 self-center" />}
        </>
      }
      note={block.author ?? (external ? addressOf(block) : KIND_LABEL[block.kind])}
    >
      {manages && (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`More for ${block.name}`}
                className="text-icon"
              >
                <Ellipsis />
              </Button>
            }
          />
          <DropdownMenuContent align="end" className="w-44">
            {external && (
              <DropdownMenuItem onClick={() => openOverlay(`edit-block:${block.id}`)}>
                Edit
              </DropdownMenuItem>
            )}
            <DropdownMenuItem onClick={() => openOverlay(`remove-block:${block.id}`)}>
              Remove
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </ListRow>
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
      <Empty className="surface-card rounded-xl">
        <EmptyHeader>
          <EmptyTitle>No external blocks in {workspace.name}</EmptyTitle>
          <EmptyDescription>
            Add an app you already use as an external block. It opens in your browser, and a
            connection can bring its records into search.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button variant="outline" onClick={() => openOverlay("catalogue")}>
            <Plus data-icon="inline-start" />
            Add a block
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <Section title="App connections">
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
                media={<BlockIcon block={block} variant="tile" />}
                title={block.name}
                description={
                  <>
                    {status === "connected" &&
                      (external.suppliesData
                        ? `Connected as ${external.account}`
                        : `Connected as ${external.account}, without records`)}
                    {status === "expired" &&
                      "Its records are missing from search until you reconnect."}
                    {status === "not-connected" && external.host}
                  </>
                }
              >
                {status === "connected" && (
                  <>
                    <Status tone="success">Connected</Status>
                    <Button
                      variant="ghost"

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
        <List>
          <SettingRow id="connections-who" label="Connections are made by">
            <Pick
              id="connections-who"
              options={[
                { value: "admins", label: "Owner and Admins" },
                { value: "anyone", label: "Everyone here" },
              ]}
            />
          </SettingRow>
          <SettingRow id="connections-agents" label="Agents can read connected records">
            <Switch id="connections-agents" defaultChecked />
          </SettingRow>
        </List>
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
        action={
          <Button variant="outline" onClick={() => openOverlay("catalogue")}>
            Add a block
          </Button>
        }
      >
        {none ? (
          <Nothing>No plugins are installed in {workspace.name}.</Nothing>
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
                note={`${block.author ?? "Community plugin"}, version 0.4.2`}
              >
                <Status tone="success">Up to date</Status>
                <Button variant="ghost">Remove</Button>
              </ListRow>
            ))}
            {extensions.map((plugin) => (
              <ListRow
                key={plugin.id}
                media={
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-lg border text-xs font-semibold text-icon"
                  >
                    {plugin.name.charAt(0)}
                  </span>
                }
                title={plugin.name}
                note={`${plugin.does} By ${plugin.author}, version ${plugin.version}`}
              >
                <Status tone="warning">Update to 1.2.0</Status>
                <Button variant="outline">Update</Button>
              </ListRow>
            ))}
          </List>
        )}
      </Section>

      <Section title="Installing">
        <List>
          <SettingRow id="plugins-who" label="Plugins are installed by">
            <Pick
              id="plugins-who"
              options={[
                { value: "owners", label: "Owner" },
                { value: "admins", label: "Owner and Admins" },
              ]}
            />
          </SettingRow>
          <SettingRow id="plugins-update" label="Update plugins automatically">
            <Switch id="plugins-update" />
          </SettingRow>
        </List>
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
      <Section title="Approvals">
        <List>
          <SettingRow id="auto-approve" label="Who may approve">
            <Pick
              id="auto-approve"
              defaultValue="admins"
              options={[
                { value: "starter", label: "Whoever started it" },
                { value: "admins", label: "Owner and Admins" },
                { value: "anyone", label: "Everyone here" },
              ]}
            />
          </SettingRow>
          <SettingRow id="auto-threshold" label="Ask before sending more than">
            <Input
              id="auto-threshold"
              type="number"
              min={1}
              defaultValue={20}
              className="w-20 text-right tabular-nums"
            />
            <span className="text-text-2">messages</span>
          </SettingRow>
          <SettingRow id="auto-outside" label="Ask before contacting anyone outside the workspace">
            <Switch id="auto-outside" defaultChecked />
          </SettingRow>
        </List>
      </Section>

      <Section title="Quiet hours">
        <List>
          <SettingRow id="auto-quiet" label="Use quiet hours">
            <Switch id="auto-quiet" checked={quiet} onCheckedChange={setQuiet} />
          </SettingRow>
          <SettingRow label="From">
            <Pick
              label="Quiet from"
              defaultValue="20:00"
              options={HOURS}
              disabled={!quiet}
              className="min-w-24"
            />
            <span className="text-text-2">to</span>
            <Pick
              label="Quiet until"
              defaultValue="07:00"
              options={HOURS}
              disabled={!quiet}
              className="min-w-24"
            />
          </SettingRow>
          <SettingRow id="auto-weekend" label="All of Saturday and Sunday">
            <Switch id="auto-weekend" defaultChecked disabled={!quiet} />
          </SettingRow>
        </List>
      </Section>

      <Section title="Stop everything">
        <List>
          <SettingRow id="auto-pause" label="Pause all automations">
            <Switch id="auto-pause" checked={paused} onCheckedChange={setPaused} />
          </SettingRow>
        </List>
      </Section>
    </>
  );
}
