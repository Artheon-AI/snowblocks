// PROTOTYPE ONLY. Phone form of the "Top bar" shell.
// A compact bar says where you are (place over workspace) and a menu button opens a full-height
// sheet with everything the desktop bar holds. Sections show as page tabs.
import { ChevronRight, Home, Inbox, Menu, Pin, Plus, Search, Settings } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  describeAt,
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  useBlocks,
  useInbox,
  usePinned,
  usePlace,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { SearchButton, UserMenu } from "../shared/menus";
import { WorkspaceButton, WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "../ui/sheet";

const ICON_BUTTON =
  "grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring";
/** Rows in the sheet are 40px high so they are easy to hit with a thumb. */
const ROW =
  "flex h-10 w-full items-center gap-2.5 rounded-md px-2 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ROW_ACTIVE = "bg-sidebar-accent font-medium text-sidebar-accent-foreground";

export default function TopbarPhone() {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const at = useProto((s) => s.at);
  const place = usePlace();
  const about = describeAt(workspace.id, at, blocks);
  const title = place.kind === "block" ? (about.block?.name ?? about.title) : about.title;
  const [open, setOpen] = useState(false);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b bg-sidebar px-1.5">
        <Sheet open={open} onOpenChange={setOpen}>
          <SheetTrigger
            render={<button type="button" aria-label="Open menu" className={ICON_BUTTON} />}
          >
            <Menu className="size-5" />
          </SheetTrigger>
          <SheetContent
            side="left"
            className="gap-0 bg-sidebar data-[side=left]:w-[86%] data-[side=left]:sm:max-w-sm"
          >
            <SheetTitle className="sr-only">Menu</SheetTitle>
            <MenuSheet close={() => setOpen(false)} />
          </SheetContent>
        </Sheet>
        <WorkspaceMenu
          trigger={
            <button
              type="button"
              aria-label={`${workspace.name}, switch workspace`}
              className="grid size-9 shrink-0 place-items-center rounded-md outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
            >
              <WorkspaceAvatar workspace={workspace} />
            </button>
          }
        />
        <div className="flex min-w-0 flex-col pl-0.5 leading-tight">
          <span className="truncate text-sm font-semibold">{title}</span>
          <span className="truncate text-[11px] text-muted-foreground">{workspace.name}</span>
        </div>
        <button
          type="button"
          aria-label="Search"
          onClick={() => openOverlay("palette")}
          className={cn(ICON_BUTTON, "ml-auto")}
        >
          <Search className="size-5" />
        </button>
      </header>
      <Content sections="page" />
    </div>
  );
}

function MenuSheet({ close }: { close: () => void }) {
  const place = usePlace();
  const blocks = useBlocks();
  const { unread, needsYou } = useInbox();
  const pins = usePinned();
  const { instance } = useWorkspace();
  const then = (action: () => void) => () => {
    close();
    action();
  };

  return (
    <>
      <div className="flex flex-col gap-2 border-b p-2 pr-12">
        <WorkspaceButton className="w-full" />
      </div>
      <nav aria-label="Workspace" className="flex min-h-0 flex-1 flex-col overflow-y-auto p-2">
        <SearchButton className="mb-2 h-10 w-full shrink-0" />
        <button
          type="button"
          onClick={then(() => go("home"))}
          className={cn(ROW, "shrink-0", place.kind === "home" && ROW_ACTIVE)}
        >
          <Home className="size-4" />
          Home
        </button>
        <button
          type="button"
          onClick={then(() => go("inbox"))}
          className={cn(ROW, "shrink-0", place.kind === "inbox" && ROW_ACTIVE)}
        >
          <Inbox className="size-4" />
          Inbox
          {(unread > 0 || needsYou.length > 0) && (
            <span className="ml-auto flex items-center gap-1.5 text-xs font-normal text-muted-foreground tabular-nums">
              {needsYou.length > 0 && (
                <span
                  className="size-1.5 rounded-full bg-warning"
                  aria-label={`${String(needsYou.length)} need you`}
                />
              )}
              {unread > 0 ? unread : null}
            </span>
          )}
        </button>

        {pins.length > 0 && (
          <div className="mt-4 flex shrink-0 flex-col">
            <span className="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
              Pinned
            </span>
            {pins.map((pin) => {
              const block = blocks.find((entry) => entry.id === pin.block);
              return (
                <button
                  key={pin.label}
                  type="button"
                  onClick={then(() => go(pin.at, { peek: pin.peek ?? null }))}
                  className={ROW}
                >
                  {block ? <BlockIcon block={block} /> : <Pin className="size-4" />}
                  <span className="truncate">{pin.label}</span>
                </button>
              );
            })}
          </div>
        )}

        {blocks.length === 0 ? (
          <button
            type="button"
            onClick={then(() => openOverlay("catalogue"))}
            className="mt-4 flex shrink-0 flex-col gap-1 rounded-lg border border-dashed p-3 text-left text-sm outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <span className="flex items-center gap-2 font-medium">
              <Plus className="size-4" />
              Add your first block
            </span>
            <span className="text-xs text-muted-foreground">
              A block is an app in this workspace: one of ours, or a tool you already use.
            </span>
          </button>
        ) : (
          groupBlocks(blocks).map((entry) => (
            <div key={entry.group} className="mt-4 flex shrink-0 flex-col">
              <span className="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
                {entry.group}
              </span>
              {entry.blocks.map((block) => (
                <SheetBlock key={block.id} block={block} then={then} />
              ))}
            </div>
          ))
        )}
      </nav>
      <div className="flex flex-col border-t p-2">
        {blocks.length > 0 && (
          <button type="button" onClick={then(() => openOverlay("catalogue"))} className={ROW}>
            <Plus className="size-4" />
            Add a block
          </button>
        )}
        <button type="button" onClick={then(() => openSettings())} className={ROW}>
          <Settings className="size-4" />
          Settings
        </button>
        <UserMenu
          side="top"
          trigger={
            <button type="button" className={cn(ROW, "h-12")}>
              <span className="grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium">
                {ME.initials}
              </span>
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="truncate text-[13px] font-medium">{instance.account.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {instance.account.email}
                </span>
              </span>
            </button>
          }
        />
      </div>
    </>
  );
}

function SheetBlock({ block, then }: { block: Block; then: (action: () => void) => () => void }) {
  const place = usePlace();
  const active = place.kind === "block" && place.block === block.id;
  const [toggled, setToggled] = useState<boolean | null>(null);
  const hasSections = block.sections.length > 0;
  const expanded = hasSections && (toggled ?? active);

  return (
    <>
      <div className="relative flex">
        <button
          type="button"
          onClick={then(() => openBlock(block))}
          className={cn(ROW, active && (expanded ? "font-medium" : ROW_ACTIVE))}
        >
          <BlockIcon block={block} />
          <span className="truncate">{block.name}</span>
          {block.kind === "external" ? (
            <OpensOutside className="mr-1 ml-auto" />
          ) : !hasSections && block.unread ? (
            <span className="mr-1 ml-auto text-xs text-muted-foreground tabular-nums">
              {block.unread}
            </span>
          ) : null}
        </button>
        {hasSections && (
          <button
            type="button"
            aria-label={expanded ? `Collapse ${block.name}` : `Expand ${block.name}`}
            aria-expanded={expanded}
            onClick={() => setToggled(!expanded)}
            className="absolute top-0 right-0 grid size-10 place-items-center rounded-md text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <ChevronRight className={cn("size-4 transition-transform", expanded && "rotate-90")} />
          </button>
        )}
      </div>
      {expanded && (
        <ul className="mb-1 ml-4 flex flex-col border-l pl-2.5">
          {block.sections.map((section) => {
            const current = active && place.kind === "block" && place.section === section.id;
            return (
              <li key={section.id}>
                <button
                  type="button"
                  onClick={then(() => openSection(block, section.id))}
                  aria-current={current ? "page" : undefined}
                  className={cn(ROW, "h-9", current && ROW_ACTIVE)}
                >
                  <span className="truncate">{section.name}</span>
                  {section.count !== undefined && (
                    <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                      {section.count}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
