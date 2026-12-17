// PROTOTYPE ONLY. What the panel of the "Rail and panel" shell lists: one block, Home, the Inbox,
// or (when the rail holds workspaces) the whole navigation of a workspace.
import {
  ChevronRight,
  ChevronsUpDown,
  Home,
  Inbox,
  LogIn,
  Pin,
  Plus,
  Search,
  Settings,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { blocksFor, type Block, type ResumeItem, type Workspace } from "../data";
import {
  go,
  groupBlocks,
  instanceOf,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  parseAt,
  switchWorkspace,
  useBlocks,
  useInbox,
  usePinned,
  usePlace,
  useResume,
  useWorkspace,
  type InboxView,
} from "../nav";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";

// ---------------------------------------------------------------- rows

const ROW =
  "flex h-8 w-full min-w-0 items-center gap-2 rounded-md px-2 text-left text-[13px] ring-sidebar-ring outline-none hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 [&>svg]:size-4 [&>svg]:shrink-0";
const ROW_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";
const COUNT = "ml-auto shrink-0 text-xs text-muted-foreground tabular-nums";

function Row({
  icon,
  label,
  end,
  active = false,
  quiet = false,
  onClick,
}: {
  icon?: ReactNode;
  label: string;
  end?: ReactNode;
  active?: boolean;
  quiet?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(ROW, quiet && "text-muted-foreground", active && ROW_ACTIVE)}
    >
      {icon}
      <span className="truncate">{label}</span>
      {end}
    </button>
  );
}

/** A row with a second, quieter line. */
function TallRow({
  icon,
  title,
  detail,
  active = false,
  onClick,
}: {
  icon?: ReactNode;
  title: string;
  detail: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "true" : undefined}
      onClick={onClick}
      className={cn(ROW, "h-auto items-start py-1.5", active && "bg-sidebar-accent")}
    >
      {icon && <span className="flex h-5 shrink-0 items-center">{icon}</span>}
      <span className="flex min-w-0 flex-col">
        <span className={cn("truncate", active && "font-medium")}>{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

function Group({ label, end, children }: { label?: string; end?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col px-2">
      {label && (
        <div className="flex h-8 items-center px-2 text-xs font-medium text-sidebar-foreground/70">
          <span className="truncate">{label}</span>
          {end && <span className="ml-auto flex items-center">{end}</span>}
        </div>
      )}
      {children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-4 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

export function AddFirstBlock({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openOverlay("catalogue")}
      className={cn(
        "flex w-full flex-col gap-1 rounded-lg border border-dashed p-3 text-left text-[13px] outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        <Plus className="size-4" />
        Add your first block
      </span>
      <span className="text-xs text-muted-foreground">
        A block is an app in this workspace: one of ours, or a tool you already use.
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- frame

function Frame({
  header,
  footer,
  children,
}: {
  header: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 w-60 flex-col text-sidebar-foreground">
      {header}
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-1 pb-3">{children}</div>
      {footer}
    </div>
  );
}

/** Name of what the panel lists, with the workspace it belongs to always under it. */
function Heading({ icon, title, end }: { icon: ReactNode; title: string; end?: ReactNode }) {
  const { workspace } = useWorkspace();
  return (
    <div className="flex h-12 shrink-0 items-center gap-2.5 px-4">
      {icon}
      <div className="flex min-w-0 flex-col leading-tight">
        <span className="truncate text-sm font-semibold">{title}</span>
        <span className="truncate text-[11px] text-muted-foreground">{workspace.name}</span>
      </div>
      {end && <div className="ml-auto flex shrink-0 items-center">{end}</div>}
    </div>
  );
}

function PlaceTile({ children }: { children: ReactNode }) {
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-lg bg-sidebar-accent [&_svg]:size-4"
    >
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- one block

function resumeBlock(item: ResumeItem): string {
  const place = parseAt(item.at);
  return place.kind === "block" ? place.block : "";
}

export function BlockPanel({ block }: { block: Block }) {
  const place = usePlace();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const settingsOpen = useProto((s) => s.settings !== null);
  const pins = usePinned().filter((pin) => pin.block === block.id);
  const resume = useResume().filter((item) => resumeBlock(item) === block.id);
  const here = place.kind === "block" && place.block === block.id && !settingsOpen;
  const external = block.external;

  return (
    <Frame
      header={
        <Heading
          icon={<BlockIcon block={block} variant="tile" />}
          title={block.name}
          end={external ? <OpensOutside /> : undefined}
        />
      }
    >
      {block.sections.length > 0 && (
        <Group>
          <nav aria-label={`${block.name} sections`} className="flex flex-col">
            {block.sections.map((section) => (
              <Row
                key={section.id}
                label={section.name}
                active={here && place.section === section.id}
                onClick={() => openSection(block, section.id)}
                end={
                  section.count !== undefined ? (
                    <span className={COUNT}>{section.count}</span>
                  ) : undefined
                }
              />
            ))}
          </nav>
        </Group>
      )}
      {external && (
        <Group>
          <dl className="flex flex-col gap-2 px-2 text-xs">
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Opens</dt>
              <dd className="truncate">{external.host}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Signed in as</dt>
              <dd className="truncate">{external.account}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Connection</dt>
              <dd>
                {external.status === "connected"
                  ? "Connected"
                  : external.status === "expired"
                    ? "Expired"
                    : "Not connected"}
              </dd>
            </div>
          </dl>
          <Button
            variant="outline"
            size="sm"
            className="mx-2 mt-3 justify-start"
            onClick={() => openBlock(block)}
          >
            Open {block.name}
            <OpensOutside className="ml-auto" />
          </Button>
        </Group>
      )}
      {pins.length > 0 && (
        <Group label="Pinned">
          {pins.map((pin) => (
            <Row
              key={pin.label}
              icon={<Pin className="text-muted-foreground" />}
              label={pin.label}
              active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
              onClick={() => go(pin.at, { peek: pin.peek ?? null })}
            />
          ))}
        </Group>
      )}
      {resume.length > 0 && (
        <Group label="Pick up where you left off">
          {resume.map((item) => (
            <TallRow
              key={item.title}
              title={item.title}
              detail={item.note}
              onClick={() => go(item.at, { peek: item.peek ?? null })}
            />
          ))}
        </Group>
      )}
      <div className="mt-auto flex flex-col gap-1 pt-3">
        <Note>{block.about}</Note>
        {block.author && <Note>{block.author}.</Note>}
      </div>
    </Frame>
  );
}

// ---------------------------------------------------------------- home and inbox

export function HomePanel() {
  const blocks = useBlocks();
  const resume = useResume();
  const pins = usePinned();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  return (
    <Frame
      header={
        <Heading
          icon={
            <PlaceTile>
              <Home />
            </PlaceTile>
          }
          title="Home"
        />
      }
    >
      {blocks.length === 0 && (
        <Group>
          <AddFirstBlock />
        </Group>
      )}
      {resume.length > 0 && (
        <Group label="Pick up where you left off">
          {resume.map((item) => {
            const block = blocks.find((entry) => entry.id === resumeBlock(item));
            return (
              <TallRow
                key={item.title}
                icon={block ? <BlockIcon block={block} /> : undefined}
                title={item.title}
                detail={item.note}
                onClick={() => go(item.at, { peek: item.peek ?? null })}
              />
            );
          })}
        </Group>
      )}
      {pins.length > 0 && (
        <Group label="Pinned">
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <Row
                key={pin.label}
                icon={block ? <BlockIcon block={block} /> : <Pin />}
                label={pin.label}
                active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
                onClick={() => go(pin.at, { peek: pin.peek ?? null })}
              />
            );
          })}
        </Group>
      )}
      {blocks.length > 0 && resume.length === 0 && pins.length === 0 && (
        <Note>
          Nothing is waiting here. Work you leave half done and the things you pin show up in this
          panel.
        </Note>
      )}
    </Frame>
  );
}

function InboxRows({ items, tone }: { items: InboxView[]; tone: "warning" | "info" }) {
  const place = usePlace();
  return items.map((item) => (
    <TallRow
      key={item.id}
      icon={
        <span
          aria-hidden
          className={cn("size-1.5 rounded-full", tone === "warning" ? "bg-warning" : "bg-info")}
        />
      }
      title={item.title}
      detail={`${item.from.name}, ${item.when}`}
      active={place.kind === "inbox" && place.item === item.id}
      onClick={() => go(`inbox/${item.id}`)}
    />
  ));
}

export function InboxPanel() {
  const { needsYou, rest, unread } = useInbox();
  const place = usePlace();
  const fresh = rest.filter((item) => item.unread);
  return (
    <Frame
      header={
        <Heading
          icon={
            <PlaceTile>
              <Inbox />
            </PlaceTile>
          }
          title="Inbox"
        />
      }
    >
      <Group>
        <Row
          label="Everything"
          active={place.kind === "inbox" && !place.item}
          onClick={() => go("inbox")}
          end={unread > 0 ? <span className={COUNT}>{unread}</span> : undefined}
        />
      </Group>
      {needsYou.length > 0 && (
        <Group label="Needs you" end={<span className="tabular-nums">{needsYou.length}</span>}>
          <InboxRows items={needsYou} tone="warning" />
        </Group>
      )}
      {fresh.length > 0 && (
        <Group label="Unread" end={<span className="tabular-nums">{fresh.length}</span>}>
          <InboxRows items={fresh} tone="info" />
        </Group>
      )}
      {needsYou.length === 0 && fresh.length === 0 && (
        <Note>You are all caught up. New approvals, questions and replies arrive here.</Note>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- a whole workspace

/** The rail holds workspaces: the panel is the workspace's entire navigation. */
export function WorkspacePanel() {
  const { workspace, instance } = useWorkspace();
  const place = usePlace();
  const blocks = useBlocks();
  const pins = usePinned();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  const groups = groupBlocks(blocks);

  return (
    <Frame
      header={
        <div className="flex h-12 shrink-0 items-center px-2">
          <WorkspaceMenu
            trigger={
              <button
                type="button"
                className="flex h-9 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring aria-expanded:bg-sidebar-accent"
              >
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate text-sm font-semibold">{workspace.name}</span>
                  <span className="truncate text-[11px] text-muted-foreground">
                    {instance.host}
                  </span>
                </span>
                <ChevronsUpDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
              </button>
            }
          />
        </div>
      }
      footer={
        <div className="flex shrink-0 flex-col border-t border-sidebar-border p-2">
          <Row
            icon={<Settings />}
            label="Settings"
            active={settingsOpen}
            onClick={() => openSettings()}
          />
          <UserMenu
            side="top"
            trigger={
              <button type="button" className={cn(ROW, "h-12 aria-expanded:bg-sidebar-accent")}>
                <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium">
                  {instance.account.initials}
                </span>
                <span className="flex min-w-0 flex-col leading-tight">
                  <span className="truncate font-medium">{instance.account.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {instance.account.email}
                  </span>
                </span>
              </button>
            }
          />
        </div>
      }
    >
      <Group>
        <Row
          quiet
          icon={<Search />}
          label="Search"
          onClick={() => openOverlay("palette")}
          end={<Kbd className="ml-auto">⌘K</Kbd>}
        />
        <Row
          icon={<Home />}
          label="Home"
          active={place.kind === "home" && !settingsOpen}
          onClick={() => go("home")}
        />
        <Row
          icon={<Inbox />}
          label="Inbox"
          active={place.kind === "inbox" && !settingsOpen}
          onClick={() => go("inbox")}
          end={
            unread > 0 || needsYou.length > 0 ? (
              <span className="ml-auto flex shrink-0 items-center gap-1.5 text-xs font-medium tabular-nums">
                {needsYou.length > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={`${String(needsYou.length)} need you`}
                  />
                )}
                {unread > 0 ? unread : null}
              </span>
            ) : undefined
          }
        />
      </Group>
      {pins.length > 0 && (
        <Group label="Pinned">
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <Row
                key={pin.label}
                icon={block ? <BlockIcon block={block} /> : <Pin />}
                label={pin.label}
                active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
                onClick={() => go(pin.at, { peek: pin.peek ?? null })}
              />
            );
          })}
        </Group>
      )}
      {blocks.length === 0 ? (
        <Group label="Blocks">
          <AddFirstBlock />
        </Group>
      ) : (
        groups.map(({ group, blocks: members }, index) => (
          <Category key={group} label={group} addBlock={index === 0}>
            {members.map((block) => (
              <BlockTree key={block.id} block={block} />
            ))}
          </Category>
        ))
      )}
    </Frame>
  );
}

/** A navigation group that folds, like a category of channels. */
function Category({
  label,
  addBlock,
  children,
}: {
  label: string;
  addBlock: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(true);
  return (
    <section className="flex flex-col px-2">
      <div className="flex h-8 items-center">
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-6 min-w-0 items-center gap-1 rounded-md pr-2 pl-1 text-xs font-medium text-sidebar-foreground/70 ring-sidebar-ring outline-none hover:text-sidebar-foreground focus-visible:ring-2"
        >
          <ChevronRight
            className={cn("size-3 shrink-0 transition-transform", open && "rotate-90")}
          />
          <span className="truncate">{label}</span>
        </button>
        {addBlock && (
          <button
            type="button"
            aria-label="Add a block"
            title="Add a block"
            onClick={() => openOverlay("catalogue")}
            className="mr-1 ml-auto grid size-5 shrink-0 place-items-center rounded-md text-sidebar-foreground ring-sidebar-ring outline-none hover:bg-sidebar-accent focus-visible:ring-2"
          >
            <Plus className="size-4" />
          </button>
        )}
      </div>
      {open && children}
    </section>
  );
}

function BlockTree({ block }: { block: Block }) {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = place.kind === "block" && place.block === block.id && !settingsOpen;
  const hasSections = block.sections.length > 0;
  const expanded = hasSections && (toggled ?? active);
  const external = block.kind === "external";
  return (
    <div className="relative flex flex-col">
      <button
        type="button"
        aria-current={active && !expanded ? "page" : undefined}
        onClick={() => openBlock(block)}
        className={cn(
          ROW,
          "pr-8",
          active && !expanded && ROW_ACTIVE,
          active && expanded && "font-medium",
        )}
      >
        <BlockIcon block={block} />
        <span className="truncate">{block.name}</span>
      </button>
      {external ? (
        <span className="pointer-events-none absolute top-1.5 right-1 grid size-5 place-items-center">
          <OpensOutside />
        </span>
      ) : hasSections ? (
        <button
          type="button"
          aria-label={expanded ? `Collapse ${block.name}` : `Expand ${block.name}`}
          onClick={() => setToggled(!expanded)}
          className="absolute top-1.5 right-1 grid size-5 place-items-center rounded-md text-sidebar-foreground ring-sidebar-ring outline-none hover:bg-sidebar-accent focus-visible:ring-2"
        >
          <ChevronRight className={cn("size-4 transition-transform", expanded && "rotate-90")} />
        </button>
      ) : block.unread ? (
        <span className="pointer-events-none absolute top-1.5 right-1 grid h-5 min-w-5 place-items-center px-1 text-xs font-medium tabular-nums">
          {block.unread}
        </span>
      ) : null}
      {expanded && (
        <ul className="mx-3.5 flex min-w-0 translate-x-px flex-col gap-1 border-l border-sidebar-border px-2.5 py-0.5">
          {block.sections.map((section) => {
            const here = active && place.kind === "block" && place.section === section.id;
            return (
              <li key={section.id}>
                <button
                  type="button"
                  aria-current={here ? "page" : undefined}
                  onClick={() => openSection(block, section.id)}
                  className={cn(ROW, "h-7 -translate-x-px", here && "bg-sidebar-accent")}
                >
                  <span className="truncate">{section.name}</span>
                  {section.count !== undefined && <span className={COUNT}>{section.count}</span>}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** What hovering another workspace in the rail shows before you switch to it. */
export function WorkspaceSummary({ workspace }: { workspace: Workspace }) {
  const scenario = useTweak("scenario");
  const added = useProto((s) => s.addedBlocks[workspace.id]);
  const instance = instanceOf(workspace.instance);
  const signedOut = instance.status === "signed-out";
  const blocks = blocksFor(workspace.id, scenario, added);
  return (
    <div className="flex h-full w-60 flex-col text-sidebar-foreground">
      <div className="flex h-12 shrink-0 items-center gap-2.5 px-4">
        <WorkspaceAvatar
          workspace={workspace}
          size="lg"
          className={cn("size-8 rounded-lg text-xs", signedOut && "opacity-40")}
        />
        <div className="flex min-w-0 flex-col leading-tight">
          <span className="truncate text-sm font-semibold">{workspace.name}</span>
          <span className="truncate text-[11px] text-muted-foreground">{instance.host}</span>
        </div>
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pt-1 pb-3">
        <Note>{workspace.about}</Note>
        <Note>
          {signedOut
            ? "You are signed out of this instance."
            : `${workspace.role}, ${String(workspace.members)} ${workspace.members === 1 ? "person" : "people"}. Signed in as ${instance.account.email}.`}
        </Note>
        {!signedOut && blocks.length > 0 && (
          <Group label="Blocks">
            <ul className="flex flex-col">
              {blocks.map((block) => (
                <li key={block.id} className="flex h-7 items-center gap-2 px-2 text-[13px]">
                  <BlockIcon block={block} />
                  <span className="truncate">{block.name}</span>
                </li>
              ))}
            </ul>
          </Group>
        )}
        <div className="px-3">
          <Button
            variant="outline"
            size="sm"
            className="w-full"
            onClick={() => switchWorkspace(workspace.id)}
          >
            {signedOut && <LogIn data-icon="inline-start" />}
            {signedOut ? `Sign in to ${instance.host}` : `Open ${workspace.name}`}
          </Button>
        </div>
      </div>
    </div>
  );
}
