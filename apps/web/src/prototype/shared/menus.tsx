// PROTOTYPE ONLY. The account menu, the connection notice and the command palette.
import {
  Bot,
  Home,
  Inbox,
  Keyboard,
  LayoutGrid,
  LogOut,
  MoonStar,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
  Sun,
  UserPlus,
  WifiOff,
} from "lucide-react";
import { useState, type ReactElement } from "react";

import { cn } from "@/lib/utils";

import { AGENT, RECORDS, WORKSPACES } from "../data";
import {
  closeOverlay,
  go,
  openBlock,
  openOverlay,
  openRecord,
  openSettings,
  switchWorkspace,
  useBlocks,
  useOnline,
  useWorkspace,
} from "../nav";
import { store, useProto } from "../state";
import { setTweak, SHELLS, useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
} from "../ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { Spinner } from "../ui/spinner";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "./identity";

/** The person's account on the current instance. Wrap any trigger element. */
export function UserMenu({
  trigger,
  side = "top",
  align = "start",
}: {
  trigger: ReactElement;
  side?: "top" | "bottom" | "right";
  align?: "start" | "center" | "end";
}) {
  const { instance } = useWorkspace();
  const theme = useTweak("theme");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent side={side} align={align} className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="flex flex-col gap-0.5 font-normal">
            <span className="font-medium text-foreground">{instance.account.name}</span>
            <span className="truncate">
              {instance.account.email} on {instance.host}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={() => openSettings("you/profile")}>
            <Settings />
            Settings
            <DropdownMenuShortcut>⌘,</DropdownMenuShortcut>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("you/agents")}>
            <Bot />
            <span className="flex flex-col">
              Personal agent
              <span className="text-xs text-muted-foreground">
                {AGENT.name}, active {AGENT.lastSeen}
              </span>
            </span>
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("you/shortcuts")}>
            <Keyboard />
            Keyboard shortcuts
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => setTweak("theme", theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? <Sun /> : <MoonStar />}
            {theme === "dark" ? "Light theme" : "Dark theme"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem>
            <LogOut />
            Sign out of {instance.host}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A search field that is really a button opening the command palette. */
export function SearchButton({
  className,
  label = "Search",
}: {
  className?: string;
  label?: string;
}) {
  return (
    <button
      type="button"
      onClick={() => openOverlay("palette")}
      className={cn(
        "flex h-8 items-center gap-2 rounded-lg border bg-background px-2 text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        className,
      )}
    >
      <Search className="size-3.5 shrink-0" />
      <span className="truncate">{label}</span>
      <Kbd className="ml-auto">⌘K</Kbd>
    </button>
  );
}

/**
 * Shown across the top when the instance cannot be reached. The shell owns connection status:
 * what is on screen stays readable, changes wait, and other instances keep working.
 */
export function ConnectionBanner() {
  const online = useOnline();
  const { instance } = useWorkspace();
  const [retrying, setRetrying] = useState(false);
  if (online) return null;
  return (
    <div
      role="status"
      className="flex min-h-9 shrink-0 items-center gap-2 border-b bg-warning/12 px-3 py-1.5 text-[13px]"
    >
      <WifiOff className="size-4 shrink-0 text-warning" />
      <span className="min-w-0">
        <span className="font-medium">Can't reach {instance.host}.</span>{" "}
        <span className="text-muted-foreground">
          You are looking at what loaded 2 minutes ago. Changes wait until it is back.
        </span>
      </span>
      <Button
        size="xs"
        variant="outline"
        className="ml-auto shrink-0"
        disabled={retrying}
        onClick={() => {
          setRetrying(true);
          window.setTimeout(() => {
            setRetrying(false);
            setTweak("conn", "online");
          }, 900);
        }}
      >
        {retrying ? <Spinner data-icon="inline-start" /> : <RefreshCw data-icon="inline-start" />}
        Try again
      </Button>
    </div>
  );
}

/** ⌘K. Go anywhere, find any record, switch workspace, run an action. */
export function CommandPalette() {
  const open = useProto((s) => s.overlay === "palette");
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const run = (action: () => void) => () => {
    closeOverlay();
    action();
  };
  const records = RECORDS.filter((record) => record.ws === workspace.id);
  const elsewhere = RECORDS.filter(
    (record) => record.ws !== workspace.id && record.type === "company",
  );

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => (next ? openOverlay("palette") : closeOverlay())}
      title="Search and commands"
      description="Go to a block, find a record, switch workspace or run a command."
      className="sm:max-w-xl"
    >
      <Command>
        <CommandInput placeholder={`Search ${workspace.name} or type a command`} />
        <CommandList className="max-h-[min(60vh,28rem)]">
          <CommandEmpty>Nothing matches. Try a company, a person or a block.</CommandEmpty>
          <CommandGroup heading="Go to">
            <CommandItem onSelect={run(() => go("home"))}>
              <Home />
              Home
              <CommandShortcut>G H</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={run(() => go("inbox"))}>
              <Inbox />
              Inbox
              <CommandShortcut>G I</CommandShortcut>
            </CommandItem>
            {blocks.map((block) => (
              <CommandItem
                key={block.id}
                value={`block ${block.name}`}
                onSelect={run(() => openBlock(block))}
              >
                <BlockIcon block={block} />
                {block.name}
                {block.kind === "external" && <OpensOutside />}
              </CommandItem>
            ))}
            {blocks.flatMap((block) =>
              block.sections.map((section) => (
                <CommandItem
                  key={`${block.id}/${section.id}`}
                  value={`${block.name} ${section.name}`}
                  onSelect={run(() => go(`b/${block.id}/${section.id}`))}
                >
                  <BlockIcon block={block} />
                  <span className="text-muted-foreground">{block.name}</span>
                  {section.name}
                </CommandItem>
              )),
            )}
          </CommandGroup>
          <CommandGroup heading={`Records in ${workspace.name}`}>
            {records.map((record) => {
              const block = blocks.find((entry) => entry.id === record.block);
              if (!block) return null;
              return (
                <CommandItem
                  key={record.ref}
                  value={`${record.title} ${record.subtitle} ${record.type}`}
                  onSelect={run(() => openRecord(record.ref, { reveal: true }))}
                >
                  <BlockIcon block={block} />
                  <span className="truncate">{record.title}</span>
                  <span className="truncate text-muted-foreground">{record.subtitle}</span>
                  <CommandShortcut>{block.name}</CommandShortcut>
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandGroup heading="In your other workspaces">
            {elsewhere.map((record) => {
              const other = WORKSPACES.find((entry) => entry.id === record.ws);
              if (!other) return null;
              return (
                <CommandItem
                  key={`${record.ws}/${record.ref}`}
                  value={`${record.title} ${other.name}`}
                  onSelect={run(() => {
                    switchWorkspace(other.id);
                    if (store.get().ws === other.id) openRecord(record.ref, { reveal: true });
                  })}
                >
                  <WorkspaceAvatar workspace={other} size="xs" />
                  <span className="truncate">{record.title}</span>
                  <span className="truncate text-muted-foreground">{record.subtitle}</span>
                  <CommandShortcut>{other.name}</CommandShortcut>
                </CommandItem>
              );
            })}
          </CommandGroup>
          <CommandGroup heading="Switch workspace">
            {WORKSPACES.map((entry, index) => (
              <CommandItem
                key={entry.id}
                value={`workspace ${entry.name}`}
                onSelect={run(() => switchWorkspace(entry.id))}
              >
                <WorkspaceAvatar workspace={entry} size="xs" />
                {entry.name}
                <CommandShortcut>⌃{index + 1}</CommandShortcut>
              </CommandItem>
            ))}
          </CommandGroup>
          <CommandGroup heading="Do">
            <CommandItem onSelect={run(() => openOverlay("catalogue"))}>
              <LayoutGrid />
              Add a block
            </CommandItem>
            <CommandItem onSelect={run(() => openOverlay("invite"))}>
              <UserPlus />
              Invite people
            </CommandItem>
            <CommandItem onSelect={run(() => openOverlay("new-workspace"))}>
              <Plus />
              New workspace
            </CommandItem>
            <CommandItem onSelect={run(() => openSettings("you/profile"))}>
              <Settings />
              Open settings
              <CommandShortcut>⌘,</CommandShortcut>
            </CommandItem>
            <CommandItem onSelect={run(() => openSettings("you/agents"))}>
              <Bot />
              Connect a personal agent
            </CommandItem>
          </CommandGroup>
          <CommandGroup heading="Prototype">
            {SHELLS.map((shell) => (
              <CommandItem
                key={shell.id}
                value={`shell ${shell.name} ${shell.like}`}
                onSelect={run(() => store.set({ shell: shell.id }))}
              >
                <Sparkles />
                Shell: {shell.name}
                <span className="text-muted-foreground">{shell.like}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
