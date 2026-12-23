// PROTOTYPE ONLY. The one shell: Discord's layout with blocks in place of servers.
//
//   title bar   Back, Forward, search, tabs ............................... help
//   rail        Home and Inbox, fixed at the top; then every block as a square tile, which
//               scroll. "Get started" is a tile above Home until first-run onboarding is
//               finished or skipped
//   page list   the open block's pages
//   page        whatever the place draws, with the record peek on its right
//
// Home and Inbox are places of their own: no page list, and the page runs to the rail. Your
// account is the same in every view: the settings cog over your avatar at the foot of the rail.
// A phone keeps all of it in one drawer; see the end of this file.
import { Menu, Search } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent, type RefObject } from "react";

import { cn } from "@/lib/utils";

import { openSearch, parseAt, useDevice } from "../nav";
import { Content } from "../shared/content";
import { store, useProto } from "../state";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { AccountRow, TitleBar } from "./rail-chrome";
import { PageList, useHasList } from "./rail-list";
import { Rail } from "./rail-tiles";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneDrawer /> : <DesktopShell />;
}

/** Discord lets its list run from 192 to 360. It is always there; you can only drag its edge. */
const LIST_MIN = 192;
const LIST_MAX = 360;

/** Your account closes the rail in every view: the settings cog above your avatar. */
function RailFoot() {
  return (
    <div className="flex shrink-0 flex-col items-center [--under:var(--frame)]">
      <span aria-hidden className="h-px w-(--rail-rule) rounded-full bg-hair-2" />
      <AccountRow />
    </div>
  );
}

// ---------------------------------------------------------------- desktop and tablet

function DesktopShell() {
  const stored = useProto((s) => s.listWidth);
  const tablet = useDevice() === "tablet";
  const list = useRef<HTMLDivElement>(null);
  const hasList = useHasList();

  return (
    <div className="flex h-full min-h-0 flex-col bg-frame">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Rail foot={<RailFoot />} />
        {/* The sheet: one surface set into the window, with a hairline and a lit top edge. It
            holds what a tab holds, which is the block's page list and the page. The tabs above
            it stand apart, so nothing on the sheet has to line up with them. */}
        <div className="relative mr-(--inset) mb-(--inset) flex min-w-0 flex-1 overflow-hidden rounded-(--r-panel) surface-panel">
          {hasList && (
            <div
              ref={list}
              style={tablet || stored === null ? undefined : { width: stored }}
              className={cn(
                "flex min-h-0 w-(--list-w) shrink-0 flex-col overflow-hidden border-r border-hair",
                tablet && "max-w-56",
              )}
            >
              <PageList />
            </div>
          )}
          {hasList && !tablet && <ResizeHandle list={list} />}
          <div className="relative flex min-w-0 flex-1 overflow-hidden">
            <Content />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The edge of the page list. Drag it, or use the arrow keys, as in Discord. */
function ResizeHandle({ list }: { list: RefObject<HTMLDivElement | null> }) {
  // The width is a token until someone drags, so it is measured.
  const [width, setWidth] = useState(LIST_MIN);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.offsetWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [list]);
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
        onDoubleClick={() => store.set({ listWidth: null })}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft") set(width - 10);
          if (event.key === "ArrowRight") set(width + 10);
          if (event.key === "Home") set(LIST_MIN);
          if (event.key === "End") set(LIST_MAX);
        }}
        className={cn(
          "absolute inset-y-2 -left-1.5 w-2 cursor-ew-resize outline-none after:absolute after:inset-y-0 after:left-[3px] after:w-0.5 after:rounded-full after:bg-transparent after:transition-colors after:delay-100 hover:after:bg-hair-3 focus-visible:after:bg-ring",
          dragging && "after:bg-hair-3",
        )}
      />
    </div>
  );
}

// ---------------------------------------------------------------- phone

const SearchButton = (
  <Button
    variant="ghost"
    size="icon-sm"
    aria-label="Search"
    onClick={() => openSearch()}
    className="-mr-1"
  >
    <Search />
  </Button>
);

/**
 * The phone: the page fills the screen and one drawer holds the navigation, as in Slack's and
 * Linear's phone apps. In a block the drawer is the rail, with your account at its foot, and the
 * block's pages.
 * On Home and Inbox, which have no pages, it is the rail alone, and the page stays in view
 * beside it, dimmed.
 */
function PhoneDrawer() {
  const [drawer, setDrawer] = useState(false);
  const at = useProto((s) => s.at);
  const settings = useProto((s) => s.settings);
  const hasList = useHasList();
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
    <div className="flex h-full min-h-0 flex-col bg-panel">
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
        trailing={SearchButton}
      />
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className={cn(
            "flex-row gap-0 border-hair-2 bg-frame p-0 pt-2",
            // With no pages to show, the drawer is only as wide as the rail.
            hasList
              ? "max-w-[88vw] data-[side=left]:w-[21rem] data-[side=left]:sm:max-w-[21rem]"
              : "data-[side=left]:w-auto",
          )}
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
            <Rail foot={<RailFoot />} />
          </div>
          {hasList && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
              <PageList />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
