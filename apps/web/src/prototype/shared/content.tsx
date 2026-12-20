// PROTOTYPE ONLY. Everything a shell does NOT own: the page for the current place, the record
// peek, Back and Forward, and (optionally) the tab strip. A shell renders <Content /> once and
// draws only its navigation around it.
import { ViewDefaultMenu } from "./open-mode";
import { PageIcon } from "./page-icon";
import { ArrowLeft, ArrowRight, Flag, Home, Inbox, Plus, X } from "lucide-react";
import {
  Component,
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useRef,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { findRecord, type Block } from "../data";
import {
  activateTab,
  closePeek,
  closeTab,
  describeAt,
  go,
  historyStep,
  openTab,
  parseAt,
  tabsMode,
  useBlocks,
  useDevice,
  useHistory,
  usePlace,
  useTabs,
  type Place,
} from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { BlockIcon } from "./identity";

const HomePage = lazy(() => import("../pages/home"));
const InboxPage = lazy(() => import("../pages/inbox"));
const RecordView = lazy(() => import("../pages/record"));
const Settings = lazy(() => import("../pages/settings"));
const StartPage = lazy(() => import("../pages/start"));
const ExternalPage = lazy(() => import("../pages/external"));
const BlockScreen = lazy(() => import("../blocks"));

// ---------------------------------------------------------------- shell slots

type Slots = {
  /** Drawn at the start of every page header, e.g. a sidebar toggle or a back button. */
  leading?: ReactNode;
  /** Drawn at the end of every page header, e.g. search and the account avatar. */
  trailing?: ReactNode;
  /** "shell" when the shell already lists the block's sections, so pages should not. */
  sections: "page" | "shell";
  /** False when the shell draws Back and Forward in its own chrome. */
  history: boolean;
};
const SlotsContext = createContext<Slots>({ sections: "page", history: true });
export const useShellSlots = () => useContext(SlotsContext);

// ---------------------------------------------------------------- back and forward

/**
 * Back and Forward through everything the person has opened: pages, peeks, settings, workspaces.
 * Page headers draw it unless the shell does (`<Content history={false} />`).
 */
export function HistoryButtons({ className }: { className?: string }) {
  const { canBack, canForward } = useHistory();
  return (
    <div className={cn("flex shrink-0 items-center", className)}>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back"
        title="Back  ⌘["
        disabled={!canBack}
        onClick={() => historyStep(-1)}
        className="text-muted-foreground"
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        title="Forward  ⌘]"
        disabled={!canForward}
        onClick={() => historyStep(1)}
        className="text-muted-foreground"
      >
        <ArrowRight />
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- page header

/**
 * The one header every page uses, so shells can be compared without the pages changing.
 * `below` is a second row (section tabs, record tabs, filters).
 */
export function PageHeader({
  title,
  icon,
  crumbs,
  children,
  below,
  className,
}: {
  title: ReactNode;
  icon?: ReactNode;
  /** Quieter text before the title, e.g. the block name. */
  crumbs?: ReactNode[];
  /** Actions on the right. */
  children?: ReactNode;
  below?: ReactNode;
  className?: string;
}) {
  const slots = useShellSlots();
  const history = useTweak("history") === "header" && slots.history;
  const phone = useDevice() === "phone";
  return (
    <header className={cn("shrink-0 border-b bg-background", className)}>
      <div className="flex h-12 items-center gap-2 px-3">
        {slots.leading}
        {history && !phone && <HistoryButtons className="-ml-1" />}
        <div className="flex min-w-0 items-center gap-2 text-sm">
          {icon}
          {crumbs?.map((crumb, index) => (
            // oxlint-disable-next-line react/no-array-index-key
            <span key={index} className="flex shrink-0 items-center gap-2 text-muted-foreground">
              {crumb}
              <span aria-hidden className="text-border">
                /
              </span>
            </span>
          ))}
          <h1 className="truncate font-medium">{title}</h1>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          {children}
          {slots.trailing}
        </div>
      </div>
      {below}
    </header>
  );
}

// ---------------------------------------------------------------- tabs

function PlaceIcon({ place, block }: { place: Place; block: Block | undefined }) {
  if (place.kind === "home") return <Home className="size-3.5 shrink-0" />;
  if (place.kind === "start") return <Flag className="size-3.5 shrink-0" />;
  if (place.kind === "inbox") return <Inbox className="size-3.5 shrink-0" />;
  return block ? <BlockIcon block={block} className="size-3.5" /> : null;
}

/** Workspace-wide tabs. Shells that put tabs in their own chrome pass `tabs={false}` to Content. */
export function TabStrip({ className }: { className?: string }) {
  const { tabs, active } = useTabs();
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const strip = useRef<HTMLDivElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [active, tabs]);
  if (tabs.length === 0) return null;
  return (
    <div
      ref={strip}
      role="tablist"
      aria-label="Open tabs"
      className={cn(
        "flex h-9 shrink-0 items-end gap-0.5 overflow-x-auto border-b bg-sidebar px-2 no-scrollbar",
        className,
      )}
    >
      {tabs.map((tab) => {
        const about = describeAt(ws, tab.at, blocks);
        const selected = tab.id === active;
        return (
          <div
            key={tab.id}
            role="tab"
            tabIndex={0}
            aria-selected={selected}
            onClick={() => activateTab(tab.id)}
            onKeyDown={(event) => {
              if (event.key === "Enter" || event.key === " ") activateTab(tab.id);
            }}
            className={cn(
              "group/tab relative flex h-8 max-w-48 min-w-24 shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border border-b-0 px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-border bg-background font-medium text-foreground"
                : "border-transparent text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
            )}
          >
            <PlaceIcon place={parseAt(tab.at)} block={about.block} />
            <span className="truncate">{about.title}</span>
            {tabs.length > 1 && (
              <button
                type="button"
                aria-label={`Close ${about.title}`}
                onClick={(event) => {
                  event.stopPropagation();
                  closeTab(tab.id);
                }}
                className={cn(
                  "ml-auto grid size-4 shrink-0 place-items-center rounded hover:bg-muted",
                  selected
                    ? "opacity-60 hover:opacity-100"
                    : "opacity-0 group-hover/tab:opacity-60",
                )}
              >
                <X className="size-3" />
              </button>
            )}
          </div>
        );
      })}
      <button
        type="button"
        aria-label="New tab"
        onClick={() => openTab("home")}
        className="mb-1 ml-0.5 grid size-6 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground"
      >
        <Plus className="size-3.5" />
      </button>
    </div>
  );
}

/** Row of the block's pages, for shells that do not list them in their own navigation. */
function BlockSubnav({ block, place }: { block: Block; place: Extract<Place, { kind: "block" }> }) {
  const slots = useShellSlots();
  if (slots.sections !== "page" || block.sections.length === 0) return null;
  return (
    <nav
      aria-label={`${block.name} pages`}
      className="flex items-center overflow-x-auto px-2 no-scrollbar"
    >
      {block.sections.map((section) => {
        const selected = (place.section ?? block.sections[0]?.id) === section.id && !place.record;
        return (
          <button
            key={section.id}
            aria-current={selected ? "page" : undefined}
            type="button"
            onClick={() => go(`b/${block.id}/${section.id}`)}
            className={cn(
              "relative flex h-9 shrink-0 items-center gap-1.5 px-2 text-[13px] outline-none after:absolute after:inset-x-2 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "font-medium text-foreground after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            <PageIcon id={section.id} />
            {section.name}
            {section.count !== undefined && (
              <span className="text-xs text-muted-foreground tabular-nums">{section.count}</span>
            )}
          </button>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------- pages

function PageFallback() {
  return (
    <div className="flex flex-1 flex-col gap-3 p-6">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-4 w-80" />
      <Skeleton className="h-40 w-full" />
    </div>
  );
}

class Boundary extends Component<
  { children: ReactNode; name: string; quiet?: boolean },
  { error: string | null }
> {
  override state = { error: null as string | null };
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  override render() {
    if (this.state.error === null) return this.props.children;
    if (this.props.quiet) return null;
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>This part of the prototype failed to draw</EmptyTitle>
          <EmptyDescription>{this.state.error}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
}

/** Wraps a lazily loaded piece so one broken file never takes the whole prototype down. */
export function Guard({
  name,
  quiet = false,
  children,
}: {
  name: string;
  /** For overlays: draw nothing while loading or after a failure. */
  quiet?: boolean;
  children: ReactNode;
}) {
  return (
    <Boundary key={name} name={name} quiet={quiet}>
      <Suspense fallback={quiet ? null : <PageFallback />}>{children}</Suspense>
    </Boundary>
  );
}

function BlockPage({ place }: { place: Extract<Place, { kind: "block" }> }) {
  const blocks = useBlocks();
  const ws = useProto((s) => s.ws);
  const block = blocks.find((entry) => entry.id === place.block);
  if (!block) {
    return (
      <>
        <PageHeader title="Not in this workspace" />
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyTitle>This workspace does not have that block</EmptyTitle>
            <EmptyDescription>
              You may have followed a link from another workspace, or the block was removed.
            </EmptyDescription>
          </EmptyHeader>
          <Button variant="outline" onClick={() => go("home")}>
            Go to Home
          </Button>
        </Empty>
      </>
    );
  }
  if (block.kind === "external") {
    return (
      <Guard name={`external-${block.id}`}>
        <ExternalPage block={block} />
      </Guard>
    );
  }
  const section = block.sections.find((entry) => entry.id === place.section) ?? block.sections[0];
  const record = place.record ? findRecord(ws, place.record) : undefined;
  return (
    <>
      <PageHeader
        icon={<BlockIcon block={block} className="text-muted-foreground" />}
        crumbs={
          record ? [block.name, ...(section ? [section.name] : [])] : section ? [block.name] : []
        }
        title={record ? record.title : (section?.name ?? block.name)}
        below={<BlockSubnav block={block} place={place} />}
      >
        {!record && <ViewDefaultMenu />}
      </PageHeader>
      <div className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Guard name={`${block.id}-${place.record ?? section?.id ?? ""}`}>
          {place.record ? (
            <RecordView recordRef={place.record} mode="page" />
          ) : (
            <BlockScreen block={block} section={section?.id ?? ""} />
          )}
        </Guard>
      </div>
    </>
  );
}

function Page() {
  const place = usePlace();
  const settingsOpen = useProto((s) => s.settings !== null);
  if (settingsOpen) {
    return (
      <Guard name="settings">
        <Settings />
      </Guard>
    );
  }
  if (place.kind === "start") {
    return (
      <Guard name="start">
        <StartPage />
      </Guard>
    );
  }
  if (place.kind === "home") {
    return (
      <Guard name="home">
        <HomePage />
      </Guard>
    );
  }
  if (place.kind === "inbox") {
    return (
      <Guard name="inbox">
        <InboxPage />
      </Guard>
    );
  }
  return <BlockPage place={place} />;
}

// ---------------------------------------------------------------- peek

function Peek() {
  const ref = useProto((s) => s.peek);
  const ws = useProto((s) => s.ws);
  const recordMode = useProto((s) => s.peekMode);
  const device = useDevice();
  if (!ref) return null;
  const record = findRecord(ws, ref);
  const view = (mode: "peek" | "modal") => (
    <Guard name={`peek-${ref}`}>
      <RecordView recordRef={ref} mode={mode} />
    </Guard>
  );
  if (device === "phone") {
    return (
      <Sheet open onOpenChange={(open) => !open && closePeek()}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="gap-0 p-0 data-[side=bottom]:h-[88dvh]"
        >
          <SheetTitle className="sr-only">{record?.title ?? "Record"}</SheetTitle>
          {view("peek")}
        </SheetContent>
      </Sheet>
    );
  }
  if (recordMode === "modal") {
    return (
      <Dialog open onOpenChange={(open) => !open && closePeek()}>
        <DialogContent
          showCloseButton={false}
          className="flex h-[min(80dvh,46rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl"
        >
          <DialogTitle className="sr-only">{record?.title ?? "Record"}</DialogTitle>
          {view("modal")}
        </DialogContent>
      </Dialog>
    );
  }
  return (
    <aside
      aria-label="Record peek"
      className="flex w-[26rem] max-w-[46%] shrink-0 flex-col border-l bg-background @max-[46rem]/body:absolute @max-[46rem]/body:inset-y-0 @max-[46rem]/body:right-0 @max-[46rem]/body:z-20 @max-[46rem]/body:max-w-full @max-[46rem]/body:shadow-xl"
    >
      {view("peek")}
    </aside>
  );
}

// ---------------------------------------------------------------- content

export function Content({
  sections = "page",
  tabs = true,
  history = true,
  leading,
  trailing,
  className,
}: {
  /** Pass "shell" when your shell lists the block's sections itself. */
  sections?: "page" | "shell";
  /** Pass false when your shell draws the workspace-wide tab strip in its own chrome. */
  tabs?: boolean;
  /** Pass false when your shell draws Back and Forward (`HistoryButtons`) in its own chrome. */
  history?: boolean;
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  const showTabs = useProto((s) => tabsMode(s) === "workspace") && tabs;
  return (
    <SlotsContext.Provider value={{ sections, history, leading, trailing }}>
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-background", className)}>
        {showTabs && <TabStrip />}
        <div className="@container/body relative flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <Page />
          </main>
          <Peek />
        </div>
      </div>
    </SlotsContext.Provider>
  );
}
