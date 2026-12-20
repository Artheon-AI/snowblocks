// PROTOTYPE ONLY. The one shell: Discord's layout with blocks in place of servers.
//
//   title bar   Back and Forward, tabs ........................... search, help
//   rail        Home, Inbox, then every block as a square tile; all of it scrolls
//   page list   the open block's pages, with your account under them
//   page        whatever the place draws, with the record peek on its right
//
// Home and Inbox are places of their own: no page list, the page runs to the rail.
// Phone form: Discord's drawer. The rail, the list and your account slide in from the left.
import { Menu, Search } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";

import { cn } from "@/lib/utils";

import { openOverlay, parseAt, useDevice } from "../nav";
import { Content } from "../shared/content";
import { StartCard } from "../shared/start";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { AccountRow, TitleBar } from "./rail-chrome";
import { PageList, useHasList } from "./rail-list";
import { Rail } from "./rail-tiles";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

/** Discord lets its list run from 192 to 360. It is always there; you can only drag its edge. */
const LIST_MIN = 192;
const LIST_MAX = 360;
const LIST_DEFAULT = 240;
/** Height of the account card plus its inset: what it covers in the corner of a page. */
const CORNER = 74;

/**
 * Your account as a card, with the first-run card above it when that is where it lives. Under a
 * block's pages it closes the list; on Home and Inbox the same card sits in the same corner.
 */
function AccountCard() {
  return (
    <div className="flex shrink-0 flex-col gap-2">
      <StartCard />
      <div className="rounded-lg border bg-card [--panel:var(--card)]">
        <AccountRow />
      </div>
    </div>
  );
}

function ListFoot() {
  return (
    <div className="shrink-0 p-2">
      <AccountCard />
    </div>
  );
}

// ---------------------------------------------------------------- desktop and tablet

function DesktopShell() {
  const stored = useProto((s) => s.listWidth);
  const tablet = useDevice() === "tablet";
  const hasList = useHasList();
  const bare = useTweak("account-bare") === "rail" ? "rail" : "card";
  const width = tablet ? 224 : Math.min(LIST_MAX, Math.max(LIST_MIN, stored));
  const corner = !hasList && bare === "card";

  return (
    <div className="flex h-full min-h-0 flex-col bg-frame [--rail:var(--frame)]">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Rail
          foot={
            !hasList && bare === "rail" ? (
              <div className="flex shrink-0 flex-col items-center [--panel:var(--frame)]">
                <span aria-hidden className="h-px w-8 rounded-full bg-foreground/10" />
                <AccountRow compact />
              </div>
            ) : undefined
          }
        />
        {hasList && (
          // Discord: the list sits on the rail's own surface, marked off by a hairline.
          <div
            style={{ width }}
            className="flex min-h-0 shrink-0 flex-col overflow-hidden rounded-tl-xl border-t border-l"
          >
            <PageList foot={<ListFoot />} />
          </div>
        )}
        {hasList && !tablet && <ResizeHandle width={width} />}
        <div
          data-corner={corner ? "" : undefined}
          className={cn(
            "group/page relative flex min-w-0 flex-1 overflow-hidden border-t border-l bg-background",
            !hasList && "rounded-tl-xl",
          )}
          style={{ "--corner": corner ? `${String(CORNER)}px` : "0px" } as CSSProperties}
        >
          <Content />
          {corner && (
            // The same account, in the same corner, where there is no list to sit under.
            <div style={{ width: width - 16 }} className="absolute bottom-2 left-2 z-10">
              <AccountCard />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/** The edge of the page list. Drag it, or use the arrow keys, as in Discord. */
function ResizeHandle({ width }: { width: number }) {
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
        onDoubleClick={() => set(LIST_DEFAULT)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") set(width - 10);
          if (event.key === "ArrowRight") set(width + 10);
          if (event.key === "Home") set(LIST_MIN);
          if (event.key === "End") set(LIST_MAX);
        }}
        className={cn(
          "absolute inset-y-0 -left-1 w-2 cursor-ew-resize outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:bg-transparent after:transition-colors hover:after:bg-foreground/20 focus-visible:after:bg-ring",
          dragging && "after:bg-foreground/30",
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------- phone

/**
 * One page at a time, and one drawer that holds all the navigation: the rail, the list beside it
 * and your account at the foot of that list. Nothing is pinned to the bottom of the screen.
 */
function PhoneShell() {
  const [drawer, setDrawer] = useState(false);
  const at = useProto((s) => s.at);
  const settings = useProto((s) => s.settings);
  const fromRail = useRef(false);

  // Picking a block in the rail keeps the drawer open on its pages. Anything else you pick is a
  // place to go to, so the drawer gets out of the way.
  useEffect(() => {
    const keep = fromRail.current && parseAt(at).kind === "block" && settings === null;
    fromRail.current = false;
    if (!keep) setDrawer(false);
  }, [at, settings]);
  // Search and the block catalogue open over everything, so the drawer steps aside for them.
  useEffect(
    () =>
      store.subscribe(() => {
        if (store.get().overlay !== null) setDrawer(false);
      }),
    [],
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background [--rail:var(--frame)]">
      <Content
        leading={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open navigation"
            onClick={() => setDrawer(true)}
            className="-ml-1"
          >
            <Menu />
          </Button>
        }
        trailing={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Search"
            onClick={() => openOverlay("palette")}
            className="-mr-1 text-muted-foreground"
          >
            <Search />
          </Button>
        }
      />
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className="w-[21rem] max-w-[88vw] flex-row gap-0 bg-frame p-0 pt-2 sm:max-w-[21rem]"
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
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
            <PageList index foot={<ListFoot />} />
          </div>
        </SheetContent>
      </Sheet>
    </div>
  );
}
