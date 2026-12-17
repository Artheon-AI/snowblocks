// PROTOTYPE ONLY. The launcher page of the "Launcher" shell, drawn at Home instead of <Content />.
// The workspace, a search field, the blocks as tiles (or live cards) by group, and two short
// strips that keep the day reachable: what needs you and where you left off.
import { ChevronsUpDown, Inbox, Pin, Plus, Settings } from "lucide-react";
import { lazy } from "react";

import { cn } from "@/lib/utils";

import { ME, type Block } from "../data";
import {
  closePeek,
  go,
  groupBlocks,
  openBlock,
  openOverlay,
  openSection,
  openSettings,
  useBlocks,
  useDevice,
  useInbox,
  usePinned,
  useResume,
  useWorkspace,
  type InboxView,
} from "../nav";
import { Guard } from "../shared/content";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { SearchButton, UserMenu } from "../shared/menus";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "../ui/card";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";

const RecordView = lazy(() => import("../pages/record"));

const FOCUS = "outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring";
const ICON_BUTTON = cn(
  "grid size-8 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
  FOCUS,
);
const GROUP_LABEL = "text-xs font-medium text-muted-foreground";

export default function LauncherHome() {
  const phone = useDevice() === "phone";
  const blocks = useBlocks();
  const cards = useTweak("launch-home") === "cards";
  const { workspace } = useWorkspace();

  return (
    <div className="@container/launch h-full min-h-0 flex-1 overflow-y-auto bg-sidebar">
      <div
        className={cn(
          "mx-auto flex min-h-full w-full max-w-6xl flex-col",
          phone ? "gap-5 px-4 pt-3 pb-8" : "gap-8 px-8 pt-4 pb-10",
        )}
      >
        <Header />
        <SearchButton
          label={phone ? "Search" : `Search ${workspace.name} or type a command`}
          className="mx-auto h-10 w-full max-w-xl shrink-0 rounded-xl px-3"
        />
        {blocks.length === 0 ? (
          <FirstVisit />
        ) : (
          <div
            className={cn(
              "grid gap-x-10 gap-y-8",
              !cards && "@[64rem]/launch:grid-cols-[minmax(0,1fr)_19rem]",
            )}
          >
            <main className="flex min-w-0 flex-col gap-6">
              {groupBlocks(blocks).map((entry, index, all) => (
                <section key={entry.group} className="flex flex-col gap-2">
                  <h2 className={GROUP_LABEL}>{entry.group}</h2>
                  {cards ? (
                    <div className="grid grid-cols-[repeat(auto-fill,minmax(15.5rem,1fr))] gap-3">
                      {entry.blocks.map((block) => (
                        <BlockCard key={block.id} block={block} />
                      ))}
                      {index === all.length - 1 && <AddCard />}
                    </div>
                  ) : (
                    <div
                      className={cn(
                        "grid gap-y-1",
                        // Tiles are centred in their column; pull the row left so the first
                        // icon lines up with the group label and the workspace avatar.
                        phone ? "-mx-1 grid-cols-4" : "-ml-7 grid-cols-[repeat(auto-fill,7rem)]",
                      )}
                    >
                      {entry.blocks.map((block) => (
                        <BlockTile key={block.id} block={block} />
                      ))}
                      {index === all.length - 1 && <AddTile />}
                    </div>
                  )}
                </section>
              ))}
            </main>
            <Day stacked={!cards} />
          </div>
        )}
      </div>
      <HomePeek />
    </div>
  );
}

// ---------------------------------------------------------------- workspace, inbox, account

function Header() {
  const { workspace, instance } = useWorkspace();
  const { unread, needsYou } = useInbox();
  const phone = useDevice() === "phone";
  return (
    <header className="flex shrink-0 items-center gap-1">
      <WorkspaceMenu
        trigger={
          <button
            type="button"
            className={cn(
              "-ml-1.5 flex h-12 min-w-0 items-center gap-2.5 rounded-xl px-1.5 pr-2 text-left hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent",
              FOCUS,
            )}
          >
            <WorkspaceAvatar workspace={workspace} size="lg" />
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-base font-semibold">{workspace.name}</span>
              <span className="truncate text-xs text-muted-foreground">{instance.host}</span>
            </span>
            <ChevronsUpDown className="ml-1 size-3.5 shrink-0 text-muted-foreground" />
          </button>
        }
      />
      <div className="ml-auto flex shrink-0 items-center gap-0.5">
        <button
          type="button"
          onClick={() => go("inbox")}
          aria-label="Inbox"
          className={cn(
            "flex h-8 items-center gap-1.5 rounded-md px-2 text-[13px] hover:bg-sidebar-accent",
            FOCUS,
          )}
        >
          <Inbox className="size-4" />
          {!phone && <span>Inbox</span>}
          {(unread > 0 || needsYou.length > 0) && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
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
        <button
          type="button"
          aria-label="Settings"
          title="Settings"
          onClick={() => openSettings()}
          className={ICON_BUTTON}
        >
          <Settings className="size-4" />
        </button>
        <UserMenu
          side="bottom"
          align="end"
          trigger={
            <button
              type="button"
              aria-label="Account"
              className={cn(
                "ml-1 grid size-8 shrink-0 place-items-center rounded-full bg-sidebar-accent text-xs font-medium hover:ring-2 hover:ring-border",
                FOCUS,
              )}
            >
              {ME.initials}
            </button>
          }
        />
      </div>
    </header>
  );
}

// ---------------------------------------------------------------- icon grid

const TILE = cn(
  "flex min-w-0 flex-col items-center gap-2 rounded-xl px-1 pt-3 pb-2.5 text-[13px] hover:bg-sidebar-accent",
  FOCUS,
);

function BlockTile({ block }: { block: Block }) {
  return (
    <button type="button" onClick={() => openBlock(block)} className={TILE}>
      <span className="relative">
        <BlockIcon block={block} variant="tile" size="xl" />
        {block.unread ? (
          <span
            aria-label={`${String(block.unread)} new`}
            className="absolute -top-1.5 -right-1.5 grid h-5 min-w-5 place-items-center rounded-full bg-foreground px-1 text-[11px] leading-none font-medium text-background tabular-nums ring-2 ring-sidebar"
          >
            {block.unread}
          </span>
        ) : null}
      </span>
      <span className="line-clamp-2 max-w-full text-center leading-tight">
        {block.name}
        {block.kind === "external" && (
          <OpensOutside className="ml-0.5 inline size-3 align-[-1px]" />
        )}
      </span>
    </button>
  );
}

function AddTile() {
  return (
    <button
      type="button"
      onClick={() => openOverlay("catalogue")}
      className={cn(TILE, "text-muted-foreground hover:text-foreground")}
    >
      <span className="grid size-14 place-items-center rounded-2xl border border-dashed">
        <Plus className="size-5" />
      </span>
      <span className="leading-tight">Add a block</span>
    </button>
  );
}

// ---------------------------------------------------------------- live cards

const CONNECTION = {
  connected: { label: "Connected", dot: "bg-success" },
  expired: { label: "Connection expired", dot: "bg-warning" },
  "not-connected": { label: "Not connected", dot: "bg-muted-foreground/50" },
} as const;

function BlockCard({ block }: { block: Block }) {
  const connection = block.external ? CONNECTION[block.external.status] : null;
  return (
    <Card size="sm" className="relative transition-shadow hover:ring-foreground/25">
      <CardHeader className="grid-cols-[auto_1fr_auto] gap-x-3 gap-y-0.5 has-data-[slot=card-action]:grid-cols-[auto_1fr_auto]">
        <BlockIcon block={block} variant="tile" size="lg" className="row-span-2" />
        <CardTitle className={cn("col-start-2 min-w-0", !block.unread && "col-span-2")}>
          <button
            type="button"
            onClick={() => openBlock(block)}
            className="flex max-w-full items-center gap-1 text-left outline-none after:absolute after:inset-0 after:rounded-xl focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
          >
            <span className="truncate">{block.name}</span>
            {block.kind === "external" && <OpensOutside />}
          </button>
        </CardTitle>
        <CardDescription className="col-span-2 col-start-2 line-clamp-2 text-xs">
          {block.about}
        </CardDescription>
        {block.unread ? (
          <CardAction className="col-start-3 row-span-1">
            <Badge variant="secondary">{block.unread} new</Badge>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="mt-auto">
        {block.external && connection ? (
          <p className="flex h-6 items-center gap-1.5 text-xs text-muted-foreground">
            <span aria-hidden className={cn("size-1.5 shrink-0 rounded-full", connection.dot)} />
            <span className="shrink-0">{connection.label}</span>
            <span className="ml-auto truncate pl-2">{block.external.host}</span>
          </p>
        ) : (
          <ul className="relative -mx-1.5 flex h-6 items-center gap-0.5 overflow-hidden">
            {block.sections.slice(0, 3).map((section) => (
              <li key={section.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => openSection(block, section.id)}
                  className="flex h-6 items-center gap-1 rounded-md px-1.5 text-xs text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {section.name}
                  {section.count !== undefined && (
                    <span className="tabular-nums opacity-70">{section.count}</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AddCard() {
  return (
    <button
      type="button"
      onClick={() => openOverlay("catalogue")}
      className={cn(
        "flex min-h-24 items-center justify-center gap-2 rounded-xl border border-dashed text-[13px] text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
        FOCUS,
      )}
    >
      <Plus className="size-4" />
      Add a block
    </button>
  );
}

// ---------------------------------------------------------------- the day

const SEVERITY: Record<NonNullable<InboxView["severity"]>, string> = {
  critical: "bg-destructive",
  warning: "bg-warning",
  info: "bg-info",
};

const STRIP_ROW =
  "flex w-full items-start gap-2.5 px-3 py-2 text-left outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-accent/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";

/**
 * "Needs you", "Pick up where you left off" and the person's pins. Beside the icon grid,
 * beneath the cards.
 */
function Day({ stacked }: { stacked: boolean }) {
  const { needsYou } = useInbox();
  const resume = useResume();
  const pins = usePinned();
  const blocks = useBlocks();
  if (needsYou.length === 0 && resume.length === 0 && pins.length === 0) return null;
  return (
    <aside
      className={cn(
        "grid content-start gap-6 @[44rem]/launch:grid-cols-2",
        stacked ? "@[64rem]/launch:grid-cols-1" : "@[64rem]/launch:grid-cols-3",
      )}
    >
      {needsYou.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className={cn(GROUP_LABEL, "flex items-center gap-1.5")}>
            Needs you
            <span className="tabular-nums opacity-70">{needsYou.length}</span>
            <button
              type="button"
              onClick={() => go("inbox")}
              className={cn("ml-auto rounded-sm font-normal hover:text-foreground", FOCUS)}
            >
              Open Inbox
            </button>
          </h2>
          <div className="flex flex-col divide-y rounded-xl bg-background ring-1 ring-foreground/10">
            {needsYou.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => go(`inbox/${item.id}`)}
                className={STRIP_ROW}
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-1.5 size-2 shrink-0 rounded-full",
                    item.severity ? SEVERITY[item.severity] : "bg-muted-foreground/50",
                  )}
                />
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.from.name}, {item.when}
                  </span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {resume.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className={GROUP_LABEL}>Pick up where you left off</h2>
          <div className="flex flex-col divide-y rounded-xl bg-background ring-1 ring-foreground/10">
            {resume.slice(0, 4).map((item) => {
              const block = blocks.find((entry) => item.at.startsWith(`b/${entry.id}/`));
              return (
                <button
                  key={`${item.at}:${item.title}`}
                  type="button"
                  onClick={() => go(item.at, { peek: item.peek ?? null })}
                  className={STRIP_ROW}
                >
                  {block && (
                    <BlockIcon block={block} className="mt-0.5 size-3.5 text-muted-foreground" />
                  )}
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-baseline gap-2">
                      <span className="truncate text-[13px] font-medium">{item.title}</span>
                      <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                        {item.when}
                      </span>
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {item.where}. {item.note}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      {pins.length > 0 && (
        <section className="flex min-w-0 flex-col gap-2">
          <h2 className={GROUP_LABEL}>Pinned</h2>
          <div className="flex flex-col divide-y rounded-xl bg-background ring-1 ring-foreground/10">
            {pins.map((pin) => {
              const block = blocks.find((entry) => entry.id === pin.block);
              return (
                <button
                  key={pin.label}
                  type="button"
                  onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                  className={cn(STRIP_ROW, "items-center")}
                >
                  {block ? (
                    <BlockIcon block={block} className="size-3.5 text-muted-foreground" />
                  ) : (
                    <Pin className="size-3.5 text-muted-foreground" />
                  )}
                  <span className="truncate text-[13px]">{pin.label}</span>
                  {block && (
                    <span className="ml-auto shrink-0 text-xs text-muted-foreground">
                      {block.name}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </section>
      )}
    </aside>
  );
}

// ---------------------------------------------------------------- first visit

function FirstVisit() {
  const { workspace } = useWorkspace();
  return (
    <Empty className="pb-24">
      <div aria-hidden className="grid grid-cols-4 gap-4">
        {Array.from({ length: 8 }, (_, index) => (
          <span
            // oxlint-disable-next-line react/no-array-index-key
            key={index}
            className={cn(
              "grid size-14 place-items-center rounded-2xl border border-dashed text-muted-foreground",
              index > 0 && "opacity-50",
            )}
          >
            {index === 0 && <Plus className="size-5" />}
          </span>
        ))}
      </div>
      <EmptyHeader>
        <EmptyTitle>Welcome to {workspace.name}</EmptyTitle>
        <EmptyDescription>
          This is where your blocks will live. A block is an app in this workspace: one of ours, or
          a tool you already use.
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent className="flex-row justify-center">
        <Button onClick={() => openOverlay("catalogue")}>
          <Plus data-icon="inline-start" />
          Add your first block
        </Button>
        <Button variant="outline" onClick={() => openOverlay("setup")}>
          Run setup
        </Button>
      </EmptyContent>
    </Empty>
  );
}

// ---------------------------------------------------------------- record peek

/**
 * <Content /> draws record peeks, and the launcher page replaces it. A record opened from the
 * palette while on the launcher still has to show, so it is drawn here as a sheet.
 */
function HomePeek() {
  const ref = useProto((s) => s.peek);
  const phone = useDevice() === "phone";
  if (!ref) return null;
  return (
    <Sheet open onOpenChange={(open) => !open && closePeek()}>
      <SheetContent
        side={phone ? "bottom" : "right"}
        showCloseButton={false}
        className={cn(
          "gap-0 p-0",
          phone ? "h-[88dvh]" : "data-[side=right]:w-[26rem] data-[side=right]:sm:max-w-[26rem]",
        )}
      >
        <SheetTitle className="sr-only">Record</SheetTitle>
        <Guard name={`peek-${ref}`}>
          <RecordView recordRef={ref} mode="peek" />
        </Guard>
      </SheetContent>
    </Sheet>
  );
}
