// PROTOTYPE ONLY. The one shell: a rail of blocks, a list of pages and the page.
//
//   title bar   Back, Forward, search, tabs ............................... help
//   rail        Home, Inbox and CRM, fixed at the top; then every block as a square tile, which
//               scroll. "Get started" is a tile above Home until somebody finishes or hides it
//   page list   the open block's pages, or those of Help
//   page        whatever the place draws, with the side view of a record on its right
//
// Home and Inbox are places of their own: no page list, and the page runs to the rail. Your
// account is the same in every view: the settings cog over your avatar at the foot of the rail.
// A phone keeps all of it in one drawer; see the end of this file.
import { GalleryVerticalEnd, Menu, Search, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";

import { cn } from "@/lib/utils";

import {
  activateTab,
  closeTab,
  describeAt,
  openSearch,
  parseAt,
  useBlocks,
  useDevice,
  useTabs,
} from "../nav";
import { Content, PlaceIcon } from "../shared/content";
import { Edge } from "../shared/edge";
import { store, useProto } from "../state";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "../ui/sheet";
import { AccountRow, HelpButton, TitleBar } from "./rail-chrome";
import { PageList, useHasList } from "./rail-list";
import { Rail, RailRule } from "./rail-tiles";

export default function RailShell() {
  return useDevice() === "phone" ? <PhoneDrawer /> : <DesktopShell />;
}

/** The list runs from 192 to 360. It is always there; you can only drag its edge. */
const LIST_MIN = 192;
const LIST_MAX = 360;

/** Your account closes the rail in every view: the settings cog above your avatar. */
function RailFoot({ help }: { help?: ReactNode }) {
  return (
    <div className="flex shrink-0 flex-col items-center [--under:var(--frame)]">
      <RailRule />
      <AccountRow help={help} />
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
          {hasList && !tablet && <ListEdge list={list} />}
          <div className="relative flex min-w-0 flex-1 overflow-hidden">
            <Content />
          </div>
        </div>
      </div>
    </div>
  );
}

/** The edge of the page list. */
function ListEdge({ list }: { list: RefObject<HTMLDivElement | null> }) {
  // The width is a token until someone drags, so it is measured.
  const [width, setWidth] = useState(LIST_MIN);
  useEffect(() => {
    const element = list.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.offsetWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [list]);
  return (
    <Edge
      label="Resize the page list"
      of="left"
      width={width}
      min={LIST_MIN}
      max={LIST_MAX}
      onWidth={(next) => store.set({ listWidth: next })}
    />
  );
}

// ---------------------------------------------------------------- phone

/** What a finger presses in the header of a page. */
function Tool({ label, icon, onClick }: { label: string; icon: ReactNode; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={onClick}
      className="text-icon hover:text-foreground"
    >
      {icon}
    </Button>
  );
}

/** The tabs of a screen that is too narrow to show them in a row. */
function OpenTabs() {
  const { tabs, active } = useTabs();
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const [open, setOpen] = useState(false);
  if (tabs.length < 2) return null;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open tabs"
            className="text-icon hover:text-foreground"
          >
            <GalleryVerticalEnd />
          </Button>
        }
      />
      <PopoverContent align="end" className="w-72 gap-0 p-1">
        <PopoverTitle className="sr-only">Open tabs</PopoverTitle>
        <ul className="flex flex-col gap-0.5">
          {tabs.map((tab) => {
            const about = describeAt(ws, tab.at, blocks);
            const current = tab.id === active;
            return (
              <li
                key={tab.id}
                className="flex items-center rounded-lg has-aria-[current=true]:bg-(--wash-on)"
              >
                <button
                  type="button"
                  aria-current={current ? "true" : undefined}
                  onClick={() => {
                    activateTab(tab.id);
                    setOpen(false);
                  }}
                  className="flex h-(--ctl) min-w-0 flex-1 items-center gap-2.5 rounded-lg px-2.5 text-left text-base text-text-2 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:font-medium aria-[current=true]:text-foreground"
                >
                  <PlaceIcon place={parseAt(tab.at)} block={about.block} />
                  <span className="truncate">{about.title}</span>
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Close ${about.title}`}
                  onClick={() => closeTab(tab.id)}
                  className="text-icon hover:text-foreground"
                >
                  <X />
                </Button>
              </li>
            );
          })}
        </ul>
      </PopoverContent>
    </Popover>
  );
}

/**
 * The phone: the page fills the screen and one drawer holds the navigation.
 * In a block or in Help the drawer is the rail and the pages beside it.
 * Elsewhere it is the rail alone, and the page stays in view beside it, dimmed. There is no title
 * bar, so Help stands at the foot of the rail and opens its own pages there.
 */
function PhoneDrawer() {
  const [drawer, setDrawer] = useState(false);
  const at = useProto((s) => s.at);
  /** Whether Help's button showed or hid its list, and on which page. Another page forgets it. */
  const [pressed, setPressed] = useState<{ at: string; shown: boolean }>();
  const help = pressed?.at === at ? pressed.shown : undefined;
  const here = useHasList();
  const inHelp = parseAt(at).kind === "help";
  const listed = help ?? here;
  const fromRail = useRef(false);

  // Picking a block in the rail keeps the drawer open on its pages. Anything else you pick is a
  // place to go to, so the drawer gets out of the way.
  useEffect(() => {
    const keep = fromRail.current && parseAt(at).kind === "block";
    fromRail.current = false;
    if (!keep) setDrawer(false);
  }, [at]);
  // Settings, search and the window behind the plus open over everything, so the drawer steps aside.
  useEffect(
    () =>
      store.subscribe(() => {
        if (store.get().overlay !== null || store.get().settings !== null) setDrawer(false);
      }),
    [],
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-panel">
      <Content
        leading={
          <Tool
            label="Open navigation"
            icon={<Menu />}
            onClick={() => {
              setPressed(undefined);
              setDrawer(true);
            }}
          />
        }
        trailing={
          <div className="flex shrink-0">
            <OpenTabs />
            <Tool label="Search" icon={<Search />} onClick={() => openSearch()} />
          </div>
        }
      />
      <Sheet open={drawer} onOpenChange={setDrawer}>
        <SheetContent
          side="left"
          blur
          showCloseButton={false}
          className={cn(
            "flex-row gap-0 border-hair-2 bg-frame p-0",
            // With no pages to show, the drawer is only as wide as the rail.
            listed
              ? "max-w-[calc(100vw-2rem)] data-[side=left]:w-[19.5rem] data-[side=left]:sm:max-w-[19.5rem]"
              : "data-[side=left]:w-auto",
          )}
        >
          <SheetTitle className="sr-only">Navigation</SheetTitle>
          <SheetDescription className="sr-only">
            Pick a block on the left, then one of its pages.
          </SheetDescription>
          <div
            className="flex min-h-0 pt-2"
            onClickCapture={() => {
              fromRail.current = true;
              window.setTimeout(() => {
                fromRail.current = false;
              }, 0);
            }}
          >
            <Rail
              foot={
                <RailFoot
                  help={
                    <HelpButton
                      expanded={(help ?? inHelp) && listed}
                      className="size-(--rail-tile) rounded-(--rail-r) [&_svg]:size-[1.125rem]"
                      onClick={() => setPressed({ at, shown: !(help ?? inHelp) })}
                    />
                  }
                />
              }
            />
          </div>
          {listed && (
            <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-panel">
              <PageList help={help === true} />
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
