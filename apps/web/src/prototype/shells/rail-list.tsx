// PROTOTYPE ONLY. The page list beside the rail: where Discord keeps a server's channels.
// A block gets a header with its own menu, then its pages one under another. A block may file
// pages under a plain heading. Home and Inbox are places of their own and have no list here;
// the two exceptions are a look ahead at agent sessions on Home, and the phone drawer, which
// lists the workspace by name because a phone has no hover to name a tile.
import { Bell, ChevronDown, Flag, Home, Inbox, Plus, SquarePen } from "lucide-react";
import { useState, type MouseEvent, type ReactElement, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  handOff,
  openBlock,
  openSettings,
  useBlocks,
  useInbox,
  usePlace,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { START_NAME, useStart } from "../pages/start-model";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { PageIcon } from "../shared/page-icon";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { createsOf, pageGroups } from "./rail-model";

// ---------------------------------------------------------------- rows

const ROW =
  "group/line flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] text-sidebar-foreground/75 outline-none hover:bg-foreground/[0.05] hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&>svg]:size-4 [&>svg]:shrink-0";
const ROW_ACTIVE =
  "bg-foreground/[0.08] font-medium text-sidebar-foreground hover:bg-foreground/[0.08]";
const COUNT = "ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums";

/** ⌘-click opens the place in a new tab. */
function visit(at: string) {
  return (event: MouseEvent) => go(at, { newTab: event.metaKey || event.ctrlKey });
}

function Line({
  icon,
  label,
  end,
  active = false,
  onClick,
}: {
  icon?: ReactNode;
  label: string;
  end?: ReactNode;
  active?: boolean;
  onClick: (event: MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(ROW, active && ROW_ACTIVE)}
    >
      {icon}
      <span className="truncate">{label}</span>
      {end}
    </button>
  );
}

/** A plain heading over some rows. It names them and does nothing else. */
function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="truncate px-2 pt-4 pb-1 text-xs font-medium text-muted-foreground">
      {children}
    </h3>
  );
}

function Badge({ children }: { children: ReactNode }) {
  return (
    <span className="ml-auto grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
      {children}
    </span>
  );
}

// ---------------------------------------------------------------- frame

function Frame({
  header,
  children,
  foot,
}: {
  header: ReactNode;
  children: ReactNode;
  foot?: ReactNode;
}) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col text-sidebar-foreground">
      {header}
      <div className="hover-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-2 pb-3">
        {children}
      </div>
      {foot}
    </div>
  );
}

const HEADER =
  "flex h-12 min-w-0 flex-1 items-center gap-2 px-4 text-left text-[15px] font-semibold outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-expanded:bg-foreground/[0.06]";

/** The name of what the column lists, as a button that opens its menu (Discord's server header). */
function Header({
  icon,
  title,
  menu,
  end,
}: {
  icon?: ReactNode;
  title: string;
  menu: (trigger: ReactElement) => ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="flex h-12 shrink-0 items-center border-b border-foreground/[0.07]">
      {menu(
        <button type="button" className={HEADER}>
          {icon}
          <span className="truncate">{title}</span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </button>,
      )}
      {end && <div className="flex shrink-0 items-center pr-2.5 pl-1">{end}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- one block

function BlockMenu({ block, trigger }: { block: Block; trigger: ReactElement }) {
  const { workspace } = useWorkspace();
  const external = block.kind === "external";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent className="min-w-56" sideOffset={4} alignOffset={8}>
        {block.author && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">{block.author}</DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => go(`b/${block.id}`, { newTab: true })}>
            Open in a new tab
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("you/notifications")}>
            Notifications
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("workspace/members")}>
            Who can use {block.name}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => openSettings(external ? "workspace/connections" : "workspace/blocks")}
          >
            {external ? "Connection" : "Block settings"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive" onClick={() => openSettings("workspace/blocks")}>
            Remove from {workspace.name}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "New" in the block's header. A chat app has no such button; every GTM tool we mapped does. */
function NewMenu({ block }: { block: Block }) {
  const creates = createsOf(block.id);
  if (creates.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`New in ${block.name}`}>
            <Plus />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>New in {block.name}</DropdownMenuLabel>
          {creates.map((thing) => (
            <DropdownMenuItem
              key={thing}
              onClick={() =>
                toast(`New ${thing.toLowerCase()}`, {
                  description: "The prototype stops here. The form belongs to the block.",
                  id: "new",
                })
              }
            >
              {thing}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BlockList({ block, foot }: ListProps & { block: Block }) {
  const place = usePlace();
  const needsYou = useInbox().needsYou.filter((item) => item.block === block.id);
  const here = place.kind === "block" && place.block === block.id;
  const current = here ? (place.section ?? block.sections[0]?.id) : undefined;
  const external = block.kind === "external";

  return (
    <Frame
      foot={foot}
      header={
        <Header
          title={block.name}
          menu={(trigger) => <BlockMenu block={block} trigger={trigger} />}
          end={external ? undefined : <NewMenu block={block} />}
        />
      }
    >
      {needsYou.length > 0 && (
        <div className="flex flex-col pb-3">
          <Line
            icon={<Bell />}
            label={`${String(needsYou.length)} ${needsYou.length === 1 ? "needs" : "need"} you`}
            onClick={visit(`inbox/${needsYou[0]?.id ?? ""}`)}
            end={<span className="ml-auto size-1.5 shrink-0 rounded-full bg-warning" />}
          />
        </div>
      )}
      {block.sections.length > 0 && (
        <nav aria-label={`${block.name} pages`} className="flex flex-col">
          {pageGroups(block).map((group) => (
            <div key={group.name ?? ""} className="flex flex-col">
              {group.name !== null && <Heading>{group.name}</Heading>}
              {group.pages.map((section) => (
                <Line
                  key={section.id}
                  icon={<PageIcon id={section.id} />}
                  label={section.name}
                  active={current === section.id}
                  onClick={visit(`b/${block.id}/${section.id}`)}
                  end={
                    section.count !== undefined ? (
                      <span className={COUNT}>{section.count}</span>
                    ) : undefined
                  }
                />
              ))}
            </div>
          ))}
        </nav>
      )}
      {external && (
        <nav aria-label={block.name} className="flex flex-col">
          <Line
            icon={<BlockIcon block={block} />}
            label={`Open ${block.name}`}
            onClick={() => handOff(block)}
            end={<OpensOutside className="ml-auto" />}
          />
        </nav>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- home, looking ahead

const SESSIONS: { heading: string; rows: string[] }[] = [
  {
    heading: "Today",
    rows: ["Import contacts from Attio", "Draft a reply to Tomás Ferreira"],
  },
  {
    heading: "Earlier",
    rows: [
      "Why did two enrichments fail?",
      "Prepare Thursday's Kestrel demo",
      "Merge duplicate companies",
      "Summarise last week's replies",
    ],
  },
];

function WorkspaceHeader({ end }: { end?: ReactNode }) {
  const { workspace } = useWorkspace();
  return (
    <Header
      icon={<WorkspaceAvatar workspace={workspace} size="sm" />}
      title={workspace.name}
      menu={(trigger) => <WorkspaceMenu trigger={trigger} alignOffset={8} />}
      end={end}
    />
  );
}

/**
 * What Home's list would hold once an agent lives there: its sessions, where Discord lists
 * conversations. Nothing here works; it is drawn to judge the layout.
 */
function SessionList({ foot }: ListProps) {
  const [open, setOpen] = useState<string | null>(null);
  const later = () =>
    toast("Sessions come with the agent", {
      description: "V1 has no agent inside Snowblocks. This list is a look ahead.",
      id: "sessions",
    });
  return (
    <Frame
      foot={foot}
      header={
        <WorkspaceHeader
          end={
            <Button variant="ghost" size="icon-sm" aria-label="New session" onClick={later}>
              <SquarePen />
            </Button>
          }
        />
      }
    >
      <nav aria-label="Agent sessions" className="flex flex-col">
        <Line icon={<Home />} label="Home" active={open === null} onClick={() => setOpen(null)} />
        {SESSIONS.map((group) => (
          <div key={group.heading} className="flex flex-col">
            <Heading>{group.heading}</Heading>
            {group.rows.map((row) => (
              <Line
                key={row}
                label={row}
                active={open === row}
                onClick={() => {
                  setOpen(row);
                  later();
                }}
              />
            ))}
          </div>
        ))}
      </nav>
    </Frame>
  );
}

// ---------------------------------------------------------------- the phone drawer's index

/**
 * The phone drawer when you are on Home or Inbox: the workspace by name. A phone has no hover,
 * so the tiles alone would never say what they are.
 */
function IndexList({ foot }: ListProps) {
  const place = usePlace();
  const blocks = useBlocks();
  const start = useStart();
  const { unread, needsYou } = useInbox();
  const waiting = needsYou.length > 0 ? needsYou.length : unread;
  return (
    <Frame foot={foot} header={<WorkspaceHeader />}>
      <nav aria-label="Workspace" className="flex flex-col">
        <Line icon={<Home />} label="Home" active={place.kind === "home"} onClick={visit("home")} />
        <Line
          icon={<Inbox />}
          label="Inbox"
          active={place.kind === "inbox"}
          onClick={visit("inbox")}
          end={waiting > 0 ? <Badge>{waiting}</Badge> : undefined}
        />
        {start.showing && (
          <Line
            icon={<Flag />}
            label={START_NAME}
            active={place.kind === "start"}
            onClick={visit("start")}
          />
        )}
        {blocks.length > 0 && <Heading>Blocks</Heading>}
        {blocks.map((block) => {
          const count = needsYou.filter((item) => item.block === block.id).length;
          return (
            <Line
              key={block.id}
              icon={<BlockIcon block={block} />}
              label={block.name}
              onClick={() => openBlock(block)}
              end={
                count > 0 ? (
                  <Badge>{count}</Badge>
                ) : block.kind === "external" ? (
                  <OpensOutside className="ml-auto" />
                ) : undefined
              }
            />
          );
        })}
      </nav>
    </Frame>
  );
}

// ---------------------------------------------------------------- the column

type ListProps = {
  /** Drawn under the list, fixed: the account row. */
  foot?: ReactNode;
};

/** The block whose pages the list shows, when the current place has a list at all. */
function useListBlock(): Block | undefined {
  const place = usePlace();
  const blocks = useBlocks();
  const settingsPage = useSettingsForm() === "page";
  if (place.kind !== "block" || settingsPage) return undefined;
  return blocks.find((entry) => entry.id === place.block);
}

/** True when the current place has a page list: a block, or Home with sessions switched on. */
export function useHasList(): boolean {
  const place = usePlace();
  const block = useListBlock();
  const sessions = useTweak("home-list") === "sessions";
  return block !== undefined || (place.kind === "home" && sessions);
}

/**
 * The list for the current place. `index` is the phone drawer: it always has a second column,
 * so places without a list of their own get the workspace index.
 */
export function PageList({ index = false, ...props }: ListProps & { index?: boolean }) {
  const place = usePlace();
  const block = useListBlock();
  const sessions = useTweak("home-list") === "sessions";
  if (block) return <BlockList key={block.id} block={block} {...props} />;
  if (index) return <IndexList {...props} />;
  if (place.kind === "home" && sessions) return <SessionList {...props} />;
  return null;
}
