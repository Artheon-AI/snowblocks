// PROTOTYPE ONLY. The one shell: Discord's layout with blocks in place of servers.
//
//   title bar   Back and Forward, tabs ........................... search, help
//   rail        Home, Inbox, then every block as a square tile; all of it scrolls. "Get started"
//               is a tile above Home until first-run onboarding is finished or skipped
//   page list   the open block's pages, with your account in a bar under them
//   page        whatever the place draws, with the record peek on its right
//
// Home and Inbox are places of their own: no page list, the page runs to the rail, and your
// account moves to the foot of the rail as the settings cog over your avatar.
// A phone has three forms to compare ("phone-nav"); see the end of this file.
import { ChevronLeft, Home, Inbox, Menu, Search } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";

import { cn } from "@/lib/utils";

import {
  go,
  openSearch,
  parseAt,
  useDevice,
  useInbox,
  usePlace,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { Content } from "../shared/content";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { AccountRow, MainMenu, TitleBar } from "./rail-chrome";
import { PageList, useHasList } from "./rail-list";
import { Rail } from "./rail-tiles";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneShell /> : <DesktopShell />;
}

/** Discord lets its list run from 192 to 360. It is always there; you can only drag its edge. */
const LIST_MIN = 192;
const LIST_MAX = 360;
const LIST_DEFAULT = 240;

/**
 * Your account under the page list, as Discord had it before the floating card: a bar that is
 * part of the list's column, not a card over it.
 */
function ListFoot() {
  return (
    <div className="shrink-0 border-t bg-foreground/[0.025] [--panel:var(--frame)]">
      <AccountRow />
    </div>
  );
}

/** Where there is no list to sit under, the same two controls close the rail. */
function RailFoot() {
  return (
    <div className="flex shrink-0 flex-col items-center [--panel:var(--frame)]">
      <span aria-hidden className="h-px w-8 rounded-full bg-foreground/10" />
      <AccountRow compact />
    </div>
  );
}

// ---------------------------------------------------------------- desktop and tablet

function DesktopShell() {
  const stored = useProto((s) => s.listWidth);
  const tablet = useDevice() === "tablet";
  const hasList = useHasList();
  const width = tablet ? 224 : Math.min(LIST_MAX, Math.max(LIST_MIN, stored));

  return (
    <div className="flex h-full min-h-0 flex-col bg-frame [--rail:var(--frame)]">
      <TitleBar />
      <div className="flex min-h-0 flex-1">
        <Rail foot={hasList ? undefined : <RailFoot />} />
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
          className={cn(
            "relative flex min-w-0 flex-1 overflow-hidden border-t border-l bg-background",
            !hasList && "rounded-tl-xl",
          )}
        >
          <Content />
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

function PhoneShell() {
  const nav = useTweak("phone-nav");
  return nav === "drawer" ? <PhoneDrawer /> : <PhoneStack bar={nav === "bar"} />;
}

const SearchButton = (
  <Button
    variant="ghost"
    size="icon-sm"
    aria-label="Search"
    onClick={() => openSearch()}
    className="-mr-1 text-muted-foreground"
  >
    <Search />
  </Button>
);

/**
 * Discord's phone app. The rail never leaves a navigation screen: it stands beside Home, beside
 * the Inbox and beside a block's pages, so no place needs a made-up list. Picking a page slides
 * it over the whole screen; Back returns to the rail and the pages. With `bar`, Home, Inbox and
 * your account move to a bar along the bottom, which hides while a page is open, as Discord's does.
 */
function PhoneStack({ bar }: { bar: boolean }) {
  const at = useProto((s) => s.at);
  const place = usePlace();
  const hasList = useHasList();
  const settings = useSettingsForm() === "page";
  // The place whose list is on screen. Any other way of arriving at a page opens the page.
  const [listAt, setListAt] = useState<string | null>(null);
  const inboxItem = place.kind === "inbox" && at !== "inbox";
  const deep = settings || inboxItem || (hasList && listAt !== at);
  const soon = (run: () => void) => window.setTimeout(run, 0);

  if (deep) {
    return (
      <div
        key={at}
        className="flex h-full min-h-0 animate-in flex-col bg-background duration-200 fade-in slide-in-from-right-6 motion-reduce:animate-none"
      >
        <Content
          leading={
            hasList && !settings ? (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Back to the pages"
                onClick={() => setListAt(at)}
                className="-ml-1"
              >
                <ChevronLeft />
              </Button>
            ) : undefined
          }
          trailing={SearchButton}
        />
      </div>
    );
  }

  const inboxAlone = bar && place.kind === "inbox";
  return (
    <div className="flex h-full min-h-0 flex-col bg-frame [--rail:var(--frame)]">
      <div className="flex min-h-0 flex-1 pt-2">
        {!inboxAlone && (
          // A tile in the rail shows that block's pages; it does not open one.
          <div
            className="flex min-h-0"
            onClickCapture={() => soon(() => setListAt(store.get().at))}
          >
            <Rail inbox={!bar} foot={bar || hasList ? undefined : <RailFoot />} />
          </div>
        )}
        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden border-t bg-background",
            !inboxAlone && "rounded-tl-xl border-l",
          )}
          // A row of the list opens its page, including the one that is already current.
          onClick={(event) => {
            if (hasList && (event.target as HTMLElement).closest("nav button")) {
              soon(() => setListAt(null));
            }
          }}
        >
          {hasList ? (
            <div className="flex min-h-0 flex-1 flex-col bg-frame">
              <PageList foot={bar ? undefined : <ListFoot />} />
            </div>
          ) : (
            <Content trailing={SearchButton} />
          )}
        </div>
      </div>
      {bar && <BottomBar />}
    </div>
  );
}

/** Discord's bottom bar: Home, Notifications and You. Here: Home, Inbox and You. */
function BottomBar() {
  const place = usePlace();
  const { needsYou, unread } = useInbox();
  const waiting = needsYou.length > 0 ? needsYou.length : unread;
  const tab = (active: boolean) =>
    cn(
      "relative flex h-full flex-1 flex-col items-center justify-center gap-1 text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset [&_svg]:size-5",
      active ? "font-medium text-foreground" : "text-muted-foreground",
    );
  return (
    <nav
      aria-label="Places"
      className="flex h-14 shrink-0 items-stretch border-t bg-frame [--panel:var(--frame)]"
    >
      <button
        type="button"
        aria-current={place.kind !== "inbox" ? "page" : undefined}
        onClick={() => go("home")}
        className={tab(place.kind !== "inbox")}
      >
        <Home />
        Home
      </button>
      <button
        type="button"
        aria-current={place.kind === "inbox" ? "page" : undefined}
        onClick={() => go("inbox")}
        className={tab(place.kind === "inbox")}
      >
        <span className="relative">
          <Inbox />
          {waiting > 0 && (
            <span className="absolute -top-1 -right-2.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-frame">
              {waiting}
            </span>
          )}
        </span>
        Inbox
      </button>
      <MainMenu
        side="top"
        align="end"
        trigger={
          <button type="button" aria-label="You, account menu" className={tab(false)}>
            <YouMark />
            You
          </button>
        }
      />
    </nav>
  );
}

function YouMark() {
  const { instance } = useWorkspace();
  return (
    <span className="grid size-5 place-items-center rounded-full bg-foreground/10 text-[9px] font-medium text-foreground">
      {instance.account.initials}
    </span>
  );
}

/**
 * Slack's and Linear's phone form, and the last round's: the page fills the screen and one
 * drawer holds the navigation. In a block it is the rail, the block's pages and your account.
 * On Home and Inbox, which have no pages, it is the rail alone.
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
        trailing={SearchButton}
      />
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          showCloseButton={false}
          className={cn(
            "flex-row gap-0 bg-frame p-0 pt-2",
            hasList ? "w-[21rem] max-w-[88vw] sm:max-w-[21rem]" : "w-[4.5rem] sm:max-w-[4.5rem]",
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
            <Rail foot={hasList ? undefined : <RailFoot />} />
          </div>
          {hasList && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-tl-xl border-t border-l">
              <PageList foot={<ListFoot />} />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
