// PROTOTYPE ONLY. The page list beside the rail: where Discord keeps a server's channels.
// A block gets a header with its own menu, then its pages one under another. A block may file
// pages under a plain heading. Home and Inbox are places of their own and have no list.
import { ChevronDown, Plus } from "lucide-react";
import type { MouseEvent, ReactElement, ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  handOff,
  openSettings,
  useBlocks,
  usePlace,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { PageIcon } from "../shared/page-icon";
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

// A row is its name in the second grey; the open one is a wash with the name in full.
const ROW =
  "group/line flex h-(--row-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon hover:[&>svg]:text-foreground";
const ROW_ACTIVE =
  "bg-(--wash-on) font-medium text-foreground hover:bg-(--wash-on) [&>svg]:text-foreground";
export const COUNT = "ml-auto shrink-0 pr-0.5 text-xs font-normal text-faint tabular-nums";

/** ⌘-click opens the place in a new tab. */
function visit(at: string) {
  return (event: MouseEvent) => go(at, { newTab: event.metaKey || event.ctrlKey });
}

export function Line({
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
    <h3 className="truncate px-2 pt-(--space-4) pb-(--space-1-5) text-xs font-medium text-faint">
      {children}
    </h3>
  );
}

// ---------------------------------------------------------------- frame

function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {header}
      <div className="hover-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-(--space-2) pb-3">
        {children}
      </div>
    </div>
  );
}

export const HEADER =
  "press flex h-(--ctl) min-w-0 items-center gap-1.5 rounded-lg px-2 text-left text-base font-semibold tracking-tight outline-none hover:bg-(--wash-on) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-expanded:bg-(--wash-on)";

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
    <div className="flex h-(--head-h) shrink-0 items-center justify-between gap-1 border-b border-hair px-2">
      {menu(
        <button type="button" className={HEADER}>
          {icon}
          <span className="truncate">{title}</span>
          <ChevronDown className="size-3.5 shrink-0 text-icon" />
        </button>,
      )}
      {end && <div className="flex shrink-0 items-center">{end}</div>}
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

function BlockList({ block }: { block: Block }) {
  const place = usePlace();
  const here = place.kind === "block" && place.block === block.id;
  const current = here ? (place.section ?? block.sections[0]?.id) : undefined;
  const external = block.kind === "external";

  return (
    <Frame
      header={
        <Header
          title={block.name}
          menu={(trigger) => <BlockMenu block={block} trigger={trigger} />}
          end={external ? undefined : <NewMenu block={block} />}
        />
      }
    >
      {block.sections.length > 0 && (
        <nav aria-label={`${block.name} pages`} className="flex flex-col gap-px">
          {pageGroups(block).map((group) => (
            <div key={group.name ?? ""} className="flex flex-col gap-px">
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

// ---------------------------------------------------------------- the column

/** The block whose pages the list shows, when the current place has a list at all. */
function useListBlock(): Block | undefined {
  const place = usePlace();
  const blocks = useBlocks();
  const settingsPage = useSettingsForm() === "page";
  if (place.kind !== "block" || settingsPage) return undefined;
  return blocks.find((entry) => entry.id === place.block);
}

/** True when the current place has a page list: only a block has one. */
export function useHasList(): boolean {
  return useListBlock() !== undefined;
}

/** The list for the current place, or nothing on Home and Inbox. */
export function PageList() {
  const block = useListBlock();
  return block ? <BlockList key={block.id} block={block} /> : null;
}
