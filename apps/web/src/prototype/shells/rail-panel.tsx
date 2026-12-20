// PROTOTYPE ONLY. What the panel of the "Rail and panel" shell lists: one block, Home or the Inbox.
import { PageIcon } from "../shared/page-icon";
import { Home, Inbox, Pin, Plus } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block, ResumeItem } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openSection,
  parseAt,
  useBlocks,
  useInbox,
  usePinned,
  usePlace,
  useResume,
  useWorkspace,
  type InboxView,
} from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";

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
                icon={<PageIcon id={section.id} />}
                label={section.name}
                active={here && (place.section ?? block.sections[0]?.id) === section.id}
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
