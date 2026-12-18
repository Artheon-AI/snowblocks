// PROTOTYPE ONLY. What the sidebar of the "Shelf" shell holds besides the shelf: the open block
// (its name, pages, pins and unfinished work), or the workspace's own pins and unfinished work
// when no block is open.
import { Pin, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block, ResumeItem } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  parseAt,
  useBlocks,
  useCurrentBlock,
  usePinned,
  useResume,
} from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { BlockPages } from "../shared/tiles";
import { useProto } from "../state";
import { Button } from "../ui/button";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "../ui/sidebar";

const ROW = "text-[13px]";

type PinItem = ReturnType<typeof usePinned>[number];

function resumeBlock(item: ResumeItem): string {
  const place = parseAt(item.at);
  return place.kind === "block" ? place.block : "";
}

/** The dashed invitation every shell shows while the workspace has no blocks. */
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

function Note({ children }: { children: ReactNode }) {
  return <p className="px-4 py-2 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

// ---------------------------------------------------------------- rows

function PinRows({ pins, icons }: { pins: PinItem[]; icons: boolean }) {
  const blocks = useBlocks();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  return (
    <SidebarMenu>
      {pins.map((pin) => {
        const block = blocks.find((entry) => entry.id === pin.block);
        return (
          <SidebarMenuItem key={pin.label}>
            <SidebarMenuButton
              isActive={at === pin.at && pin.peek !== undefined && pin.peek === peek}
              onClick={() => go(pin.at, { peek: pin.peek ?? null })}
              className={ROW}
            >
              {icons && block ? (
                <BlockIcon block={block} />
              ) : (
                <Pin className="text-muted-foreground" />
              )}
              <span>{pin.label}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function ResumeRows({ items, icons }: { items: ResumeItem[]; icons: boolean }) {
  const blocks = useBlocks();
  return (
    <SidebarMenu>
      {items.map((item) => {
        const block = icons ? blocks.find((entry) => entry.id === resumeBlock(item)) : undefined;
        return (
          <SidebarMenuItem key={item.title}>
            <SidebarMenuButton
              onClick={() => go(item.at, { peek: item.peek ?? null })}
              className={cn(ROW, "h-auto items-start py-1.5")}
            >
              {block && (
                <span className="flex h-5 shrink-0 items-center">
                  <BlockIcon block={block} />
                </span>
              )}
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{item.title}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {item.note}, {item.when.toLowerCase()}
                </span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        );
      })}
    </SidebarMenu>
  );
}

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <SidebarGroup>
      <SidebarGroupLabel>{label}</SidebarGroupLabel>
      <SidebarGroupContent>{children}</SidebarGroupContent>
    </SidebarGroup>
  );
}

// ---------------------------------------------------------------- one block

function ExternalDetails({ block }: { block: Block }) {
  const external = block.external;
  if (!external) return null;
  const status =
    external.status === "connected"
      ? "Connected"
      : external.status === "expired"
        ? "Expired"
        : "Not connected";
  return (
    <div className="flex flex-col gap-3 px-2 pt-1">
      <dl className="flex flex-col gap-2 text-xs">
        {[
          ["Opens", external.host],
          ["Signed in as", external.account],
          ["Connection", status],
        ].map(([term, value]) => (
          <div key={term} className="flex flex-col">
            <dt className="text-muted-foreground">{term}</dt>
            <dd className="truncate">{value}</dd>
          </div>
        ))}
      </dl>
      <Button
        variant="outline"
        size="sm"
        className="justify-start"
        onClick={() => openBlock(block)}
      >
        Open {block.name}
        <OpensOutside className="ml-auto" />
      </Button>
    </div>
  );
}

function BlockBody({ block }: { block: Block }) {
  const pins = usePinned().filter((pin) => pin.block === block.id);
  const resume = useResume().filter((item) => resumeBlock(item) === block.id);
  const empty = block.sections.length === 0;
  return (
    <>
      <SidebarGroup>
        <div className="flex h-8 items-center gap-2 px-2">
          <BlockIcon block={block} variant="tile" size="sm" />
          <h2 className="truncate text-sm font-semibold">{block.name}</h2>
        </div>
        {!empty && (
          <nav aria-label={`${block.name} pages`} className="pt-1">
            <BlockPages block={block} />
          </nav>
        )}
        {empty && (
          <p className="px-2 pt-1 pb-2 text-xs leading-relaxed text-muted-foreground">
            {block.about}
          </p>
        )}
        {empty && <ExternalDetails block={block} />}
      </SidebarGroup>
      {pins.length > 0 && (
        <Group label="Pinned">
          <PinRows pins={pins} icons={false} />
        </Group>
      )}
      {resume.length > 0 && (
        <Group label="Pick up where you left off">
          <ResumeRows items={resume} icons={false} />
        </Group>
      )}
    </>
  );
}

// ---------------------------------------------------------------- the workspace

function WorkspaceBody() {
  const pins = usePinned();
  const resume = useResume();
  if (pins.length === 0 && resume.length === 0) {
    return (
      <Note>
        Nothing is waiting here. The things you pin and the work you leave half done show up in this
        space.
      </Note>
    );
  }
  return (
    <>
      {pins.length > 0 && (
        <Group label="Pinned">
          <PinRows pins={pins} icons />
        </Group>
      )}
      {resume.length > 0 && (
        <Group label="Pick up where you left off">
          <ResumeRows items={resume} icons />
        </Group>
      )}
    </>
  );
}

/** Everything in the sidebar that is not the shelf, the workspace's own rows or the account. */
export function ShelfBody() {
  const blocks = useBlocks();
  const block = useCurrentBlock();
  // On a first visit the shelf itself carries the invitation, so this space stays quiet.
  if (blocks.length === 0) return null;
  return block ? <BlockBody block={block} /> : <WorkspaceBody />;
}
