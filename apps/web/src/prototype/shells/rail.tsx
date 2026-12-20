// PROTOTYPE ONLY. The one shell: Discord's layout with blocks in place of servers.
//
//   title bar   Back and Forward, search, tabs ............. inbox tray, help
//   rail        Home (the workspace mark), then every block as a square tile
//   page list   the open block's pages, or Home's own list
//   page        whatever the place draws, with the record peek on its right
//   panel       your account, floating over the foot of the rail and the page list
//
// Tweaks move the pieces around this frame; the frame itself stays.
// Phone form: Discord's drawer. The rail and the page list slide in from the left.
import { Inbox, Menu, PanelLeft, Search } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { go, openOverlay, useDevice, useInbox, useSettingsForm, useWorkspace } from "../nav";
import { Content } from "../shared/content";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { AccountRow, MainMenu, TitleBar } from "./rail-chrome";
import { PageList } from "./rail-list";
import { Rail } from "./rail-tiles";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

type PanelMode = "float" | "glass" | "docked" | "list" | "rail" | "none";

function usePanelMode(): PanelMode {
  const raw = useTweak("panel");
  return raw === "glass" || raw === "docked" || raw === "list" || raw === "rail" || raw === "none"
    ? raw
    : "float";
}

/** Discord lets its list run from 192 to 360 and opens it at 303. Pages have shorter names. */
const LIST_MIN = 192;
const LIST_MAX = 360;
/** Height of the account row plus its 8px inset: what a floating panel covers. */
const PANEL_COVERS = 64;

// ---------------------------------------------------------------- desktop and tablet

function DesktopShell() {
  const panel = usePanelMode();
  const frameRaw = useTweak("frame");
  const frame = frameRaw === "inset" || frameRaw === "flat" ? frameRaw : "sheet";
  const settings = useSettingsForm();
  const hideable = useTweak("list-hide") !== "never";
  const hidden = useProto((s) => s.listHidden) && hideable;
  const stored = useProto((s) => s.listWidth);
  const tablet = useDevice() === "tablet";
  const searchInHeader = useTweak("search-at") === "header";

  const showList = settings !== "page" && !hidden;
  const width = tablet ? 200 : Math.min(LIST_MAX, Math.max(LIST_MIN, stored));
  const floating = panel === "float" || panel === "glass";
  const clear = floating ? PANEL_COVERS : 0;

  // ⌘B puts the page list away and brings it back.
  useEffect(() => {
    if (!hideable) return;
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "b") {
        event.preventDefault();
        store.set((s) => ({ listHidden: !s.listHidden }));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hideable]);

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col",
        frame === "flat" ? "bg-sidebar [--rail:var(--sidebar)]" : "bg-frame [--rail:var(--frame)]",
      )}
    >
      <div className={cn(frame === "flat" && "border-b")}>
        <TitleBar />
      </div>
      <div className="flex min-h-0 flex-1">
        {/* The rail and the page list share one box, so the panel can lie across both. */}
        <div className="relative flex shrink-0 flex-col">
          <div className="flex min-h-0 flex-1">
            <Rail
              clear={clear}
              fade={panel === "float"}
              className={cn(frame === "flat" && "border-r")}
              foot={
                panel === "rail" ? (
                  <div className="flex shrink-0 flex-col items-center [--panel:var(--rail)]">
                    <span aria-hidden className="h-px w-8 rounded-full bg-foreground/10" />
                    <AccountRow compact />
                  </div>
                ) : undefined
              }
            />
            {showList && (
              <div
                style={{ width }}
                className={cn(
                  "flex min-h-0 shrink-0 flex-col overflow-hidden",
                  // Discord: the list sits on the rail's own surface, marked off by a hairline.
                  frame === "sheet" && "rounded-tl-xl border-t border-l",
                  frame === "flat" && "bg-sidebar",
                )}
              >
                <PageList
                  clear={clear}
                  fade={panel === "float"}
                  foot={
                    panel === "list" ? (
                      <div className="shrink-0 border-t [--panel:var(--sidebar)]">
                        <AccountRow />
                      </div>
                    ) : undefined
                  }
                />
              </div>
            )}
          </div>
          {panel === "docked" && (
            <div
              className={cn(
                "shrink-0 border-t [--panel:var(--rail)]",
                frame === "sheet" && showList && "border-t-0",
              )}
            >
              <AccountRow compact={!showList} />
            </div>
          )}
          {floating && (
            <div
              className={cn(
                "absolute right-2 bottom-2 left-2 z-10 rounded-lg border",
                panel === "glass"
                  ? "border-foreground/10 bg-background/60 shadow-sm backdrop-blur-md [--panel:var(--background)]"
                  : "bg-card [--panel:var(--card)]",
              )}
            >
              <AccountRow compact={!showList} />
            </div>
          )}
        </div>
        {showList && !tablet && <ResizeHandle width={width} flat={frame === "flat"} />}
        <div
          className={cn(
            "flex min-w-0 flex-1 overflow-hidden bg-background",
            frame === "sheet" && "border-t border-l",
            frame === "sheet" && !showList && "rounded-tl-xl",
            frame === "inset" && "mr-2 mb-2 rounded-xl ring-1 ring-border",
            frame === "flat" && showList && "border-l",
          )}
        >
          <Content
            sections="shell"
            tabs={false}
            history={false}
            leading={hideable && settings !== "page" ? <ListToggle hidden={hidden} /> : undefined}
            trailing={searchInHeader ? <HeaderSearch /> : undefined}
          />
        </div>
      </div>
    </div>
  );
}

function ListToggle({ hidden }: { hidden: boolean }) {
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      aria-label={hidden ? "Show the page list" : "Hide the page list"}
      aria-pressed={!hidden}
      title={`${hidden ? "Show" : "Hide"} the page list  ⌘B`}
      onClick={() => store.set((s) => ({ listHidden: !s.listHidden }))}
      className="-ml-1 text-muted-foreground"
    >
      <PanelLeft />
    </Button>
  );
}

/** Discord's channel search: a short field at the top right of the page. */
function HeaderSearch() {
  return (
    <button
      type="button"
      onClick={() => openOverlay("palette")}
      className="flex h-7 w-44 items-center gap-2 rounded-md bg-muted px-2 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring @max-3xl/body:w-auto"
    >
      <Search className="size-3.5 shrink-0" />
      <span className="truncate @max-3xl/body:hidden">Search</span>
      <Kbd className="ml-auto @max-3xl/body:hidden">⌘K</Kbd>
    </button>
  );
}

/** The edge of the page list. Drag it, or use the arrow keys, as in Discord. */
function ResizeHandle({ width, flat }: { width: number; flat: boolean }) {
  const start = useRef<{ x: number; width: number } | null>(null);
  const [dragging, setDragging] = useState(false);
  const set = (next: number) =>
    store.set({ listWidth: Math.round(Math.min(LIST_MAX, Math.max(LIST_MIN, next))) });
  return (
    <div className="relative z-20 w-0">
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the page list"
        aria-valuemin={LIST_MIN}
        aria-valuemax={LIST_MAX}
        aria-valuenow={width}
        tabIndex={0}
        onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          start.current = { x: event.clientX, width };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (start.current) set(start.current.width + event.clientX - start.current.x);
        }}
        onPointerUp={() => {
          start.current = null;
          setDragging(false);
        }}
        onDoubleClick={() => set(240)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") set(width - 10);
          if (event.key === "ArrowRight") set(width + 10);
          if (event.key === "Home") set(LIST_MIN);
          if (event.key === "End") set(LIST_MAX);
        }}
        className={cn(
          "absolute inset-y-0 -left-1 w-2 cursor-ew-resize outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-transparent after:transition-colors hover:after:bg-foreground/20 focus-visible:after:bg-ring",
          dragging && "after:bg-foreground/30",
          flat && "-left-[3px]",
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------- phone

function PhoneShell() {
  const [drawer, setDrawer] = useState(false);
  const at = useProto((s) => s.at);
  const settings = useProto((s) => s.settings);
  const fromRail = useRef(false);

  // Picking a block keeps the drawer open on its pages; picking a page closes it. Discord's way.
  useEffect(() => {
    if (fromRail.current) fromRail.current = false;
    else setDrawer(false);
  }, [at, settings]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background [--rail:var(--frame)]">
      <Content
        sections="page"
        tabs={false}
        history={false}
        leading={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Blocks and pages"
            onClick={() => setDrawer(true)}
            className="-ml-1"
          >
            <Menu />
          </Button>
        }
      />
      <YouBar />
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="w-[21rem] max-w-[90vw] flex-row gap-0 bg-frame p-0 pt-2 sm:max-w-[21rem]"
        >
          <SheetTitle className="sr-only">Blocks and pages</SheetTitle>
          <SheetDescription className="sr-only">
            Pick a block on the left, then one of its pages.
          </SheetDescription>
          <div
            className="flex min-h-0"
            onClickCapture={() => {
              fromRail.current = true;
              window.setTimeout(() => {
                fromRail.current = false;
              }, 0);
            }}
          >
            <Rail />
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-tl-xl border-t border-l">
            <PageList clear={0} fade={false} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}

/** Discord's bar at the foot of the phone app: you, search and what is waiting. */
function YouBar() {
  const { instance } = useWorkspace();
  const { unread, needsYou } = useInbox();
  const waiting = needsYou.length > 0 ? needsYou.length : unread;
  return (
    <div className="flex h-14 shrink-0 items-center gap-1 border-t bg-frame px-2 pb-[env(safe-area-inset-bottom)] [--panel:var(--frame)]">
      <div className="min-w-0 flex-1">
        <AccountRowSlim />
      </div>
      <BarAction label="Search" onClick={() => openOverlay("palette")}>
        <Search />
      </BarAction>
      <BarAction label={`Inbox, ${String(waiting)} waiting`} onClick={() => go("inbox")}>
        <Inbox />
        {waiting > 0 && (
          <span className="absolute top-0.5 right-0.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
            {waiting}
          </span>
        )}
      </BarAction>
      <span className="sr-only">{instance.host}</span>
    </div>
  );
}

function AccountRowSlim() {
  const { instance, workspace } = useWorkspace();
  return (
    <MainMenu
      trigger={
        <button
          type="button"
          aria-label={`${instance.account.name}, account menu`}
          className="flex h-10 max-w-full min-w-0 items-center gap-2 rounded-md px-1 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-foreground/[0.06]"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/10 text-xs font-medium">
            {instance.account.initials}
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-[13px] font-semibold">{instance.account.name}</span>
            <span className="truncate text-[11px] text-muted-foreground">{workspace.name}</span>
          </span>
        </button>
      }
    />
  );
}

function BarAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="ghost"
      size="icon-lg"
      aria-label={label}
      onClick={onClick}
      className="relative text-muted-foreground"
    >
      {children}
    </Button>
  );
}
