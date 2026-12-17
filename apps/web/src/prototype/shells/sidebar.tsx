// PROTOTYPE ONLY. Shell 1, "Sidebar" (Linear, Attio).
// One sidebar holds the workspace, the shell's own places (Home, Inbox), pins and every block.
// Tweaks: where a block's sections sit, how the content is framed, grouped or flat blocks.
// Phone form: the sidebar becomes a drawer opened from the page header.
import { ChevronRight, Home, Inbox, Pin, Plus, Search, Settings } from "lucide-react";
import { useState, type CSSProperties } from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  useBlocks,
  useCurrentBlock,
  useDevice,
  useInbox,
  usePinned,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { UserMenu } from "../shared/menus";
import { WorkspaceButton } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Kbd } from "../ui/kbd";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "../ui/sidebar";

const ROW = "text-[13px]";

export default function SidebarShell() {
  const frame = useTweak("sb-frame");
  const sections = useTweak("sb-sections");
  const phone = useDevice() === "phone";
  const variant = frame === "floating" ? "floating" : frame === "inset" ? "inset" : "sidebar";
  const sectionsInShell = !phone && sections !== "tabs";

  return (
    <SidebarProvider style={{ "--sidebar-width": "15.25rem" } as CSSProperties}>
      <Sidebar variant={variant} collapsible="icon">
        <SidebarHeader>
          <WorkspaceSlot />
        </SidebarHeader>
        <SidebarContent>
          <ShellPlaces />
          <Pins />
          <Blocks nested={sections === "nested" || phone} />
        </SidebarContent>
        <SidebarFooter>
          <Footer />
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset
        className={cn(
          "min-h-0 min-w-0 overflow-hidden",
          frame === "inset" && "md:shadow-none md:ring-1 md:ring-border",
        )}
      >
        <div className="flex min-h-0 flex-1">
          {sections === "panel" && !phone && <SectionPanel />}
          <Content
            sections={sectionsInShell ? "shell" : "page"}
            leading={<SidebarTrigger className="-ml-1 text-muted-foreground" />}
          />
        </div>
      </SidebarInset>
    </SidebarProvider>
  );
}

function WorkspaceSlot() {
  const { state } = useSidebar();
  return <WorkspaceButton compact={state === "collapsed"} className="w-full" />;
}

function ShellPlaces() {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const { unread, needsYou } = useInbox();
  return (
    <SidebarGroup>
      <SidebarGroupContent>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Search and commands"
              onClick={() => openOverlay("palette")}
              className={cn(ROW, "text-muted-foreground")}
            >
              <Search />
              <span>Search</span>
              <Kbd className="ml-auto group-data-[collapsible=icon]:hidden">⌘K</Kbd>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Home"
              isActive={place.kind === "home" && !settingsOpen}
              onClick={() => go("home")}
              className={ROW}
            >
              <Home />
              <span>Home</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton
              tooltip="Inbox"
              isActive={place.kind === "inbox" && !settingsOpen}
              onClick={() => go("inbox")}
              className={ROW}
            >
              <Inbox />
              <span>Inbox</span>
            </SidebarMenuButton>
            {(unread > 0 || needsYou.length > 0) && (
              <SidebarMenuBadge className="gap-1.5">
                {needsYou.length > 0 && (
                  <span
                    className="size-1.5 rounded-full bg-warning"
                    aria-label={`${String(needsYou.length)} need you`}
                  />
                )}
                {unread > 0 ? unread : null}
              </SidebarMenuBadge>
            )}
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function Pins() {
  const pins = usePinned();
  const blocks = useBlocks();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  if (pins.length === 0) return null;
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Pinned</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <SidebarMenuItem key={pin.label}>
                <SidebarMenuButton
                  isActive={at === pin.at && (pin.peek ?? null) === peek && pin.peek !== undefined}
                  onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                  className={ROW}
                >
                  {block ? <BlockIcon block={block} /> : <Pin />}
                  <span>{pin.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
}

function Blocks({ nested }: { nested: boolean }) {
  const blocks = useBlocks();
  const grouping = useTweak("sb-groups");
  const groups = grouping === "flat" ? [{ group: "Blocks", blocks }] : groupBlocks(blocks);

  if (blocks.length === 0) {
    return (
      <SidebarGroup className="group-data-[collapsible=icon]:hidden">
        <SidebarGroupLabel>Blocks</SidebarGroupLabel>
        <SidebarGroupContent>
          <button
            type="button"
            onClick={() => openOverlay("catalogue")}
            className="flex w-full flex-col gap-1 rounded-lg border border-dashed p-3 text-left text-[13px] outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <span className="flex items-center gap-2 font-medium">
              <Plus className="size-4" />
              Add your first block
            </span>
            <span className="text-xs text-muted-foreground">
              A block is an app in this workspace: one of ours, or a tool you already use.
            </span>
          </button>
        </SidebarGroupContent>
      </SidebarGroup>
    );
  }

  return (
    <>
      {groups.map(({ group, blocks: members }, index) => (
        <SidebarGroup key={group}>
          <SidebarGroupLabel>{group}</SidebarGroupLabel>
          {index === 0 && (
            <SidebarGroupAction title="Add a block" onClick={() => openOverlay("catalogue")}>
              <Plus />
              <span className="sr-only">Add a block</span>
            </SidebarGroupAction>
          )}
          <SidebarGroupContent>
            <SidebarMenu>
              {members.map((block) => (
                <BlockRow key={block.id} block={block} nested={nested} />
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      ))}
    </>
  );
}

function BlockRow({ block, nested }: { block: Block; nested: boolean }) {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  const justOpened = useProto((s) => s.handoff?.block === block.id);
  const [toggled, setToggled] = useState<boolean | null>(null);
  const active = place.kind === "block" && place.block === block.id && !settingsOpen;
  const hasSections = nested && block.sections.length > 0;
  const expanded = hasSections && (toggled ?? active);
  const external = block.kind === "external";

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        tooltip={external ? `${block.name}, opens outside Snowblocks` : block.name}
        isActive={active && !expanded}
        onClick={() => openBlock(block)}
        className={cn(ROW, active && expanded && "font-medium")}
      >
        <BlockIcon block={block} />
        <span>{block.name}</span>
      </SidebarMenuButton>
      {external ? (
        <SidebarMenuBadge>
          <OpensOutside className={cn(justOpened && "text-foreground")} />
        </SidebarMenuBadge>
      ) : hasSections ? (
        <SidebarMenuAction
          aria-label={expanded ? `Collapse ${block.name}` : `Expand ${block.name}`}
          onClick={() => setToggled(!expanded)}
        >
          <ChevronRight className={cn("transition-transform", expanded && "rotate-90")} />
        </SidebarMenuAction>
      ) : block.unread ? (
        <SidebarMenuBadge>{block.unread}</SidebarMenuBadge>
      ) : null}
      {expanded && (
        <SidebarMenuSub>
          {block.sections.map((section) => (
            <SidebarMenuSubItem key={section.id}>
              <SidebarMenuSubButton
                render={<button type="button" />}
                isActive={active && place.kind === "block" && place.section === section.id}
                onClick={() => openSection(block, section.id)}
                className={cn(ROW, "w-full")}
              >
                <span>{section.name}</span>
                {section.count !== undefined && (
                  <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                    {section.count}
                  </span>
                )}
              </SidebarMenuSubButton>
            </SidebarMenuSubItem>
          ))}
        </SidebarMenuSub>
      )}
    </SidebarMenuItem>
  );
}

function Footer() {
  const settingsOpen = useProto((s) => s.settings !== null);
  const { instance } = useWorkspace();
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton
          tooltip="Settings"
          isActive={settingsOpen}
          onClick={() => openSettings()}
          className={ROW}
        >
          <Settings />
          <span>Settings</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
      <SidebarMenuItem>
        <UserMenu
          side="top"
          trigger={
            <SidebarMenuButton size="lg" tooltip={instance.account.name}>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium group-data-[collapsible=icon]:size-8">
                {ME.initials}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-medium">{instance.account.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {instance.account.email}
                </span>
              </span>
            </SidebarMenuButton>
          }
        />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}

/** Tweak "Second column": the current block's sections in their own column beside the sidebar. */
function SectionPanel() {
  const block = useCurrentBlock();
  const place = usePlace();
  if (!block || block.sections.length === 0 || place.kind !== "block") return null;
  return (
    <nav
      aria-label={`${block.name} sections`}
      className="flex w-48 shrink-0 flex-col gap-3 border-r bg-background p-2"
    >
      <div className="flex h-8 items-center gap-2 px-2 pt-1">
        <BlockIcon block={block} variant="tile" size="sm" />
        <span className="truncate text-sm font-semibold">{block.name}</span>
      </div>
      <ul className="flex flex-col gap-0.5">
        {block.sections.map((section) => {
          const active = place.section === section.id;
          return (
            <li key={section.id}>
              <button
                type="button"
                onClick={() => openSection(block, section.id)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  active
                    ? "bg-accent font-medium text-accent-foreground"
                    : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <span className="truncate">{section.name}</span>
                {section.count !== undefined && (
                  <span className="ml-auto text-xs tabular-nums">{section.count}</span>
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
