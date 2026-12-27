// PROTOTYPE ONLY. Everything the shell does NOT own: the page for the current place, the record
// peek and the settings window. The shell renders <Content /> once and draws only its navigation
// around it.
import { ViewDefaultMenu } from "./open-mode";
import { ArrowLeft, ArrowRight, CircleHelp, Flag, Home, Inbox } from "lucide-react";
import { Component, createContext, lazy, Suspense, useContext, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { HeaderViews, Stepper } from "../blocks/crm/header";
import { findRecord, type Block } from "../data";
import {
  closePeek,
  go,
  historyStep,
  useBlocks,
  useDevice,
  useHistory,
  usePlace,
  type Place,
} from "../nav";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { BlockIcon } from "./identity";
import { OwnerNotice, StaleNotice } from "./menus";
import { WorkspaceTitle } from "./workspace-menu";

const HelpPage = lazy(() => import("../pages/help"));
const HomePage = lazy(() => import("../pages/home"));
const InboxPage = lazy(() => import("../pages/inbox"));
const RecordView = lazy(() => import("../pages/record"));
const Settings = lazy(() => import("../pages/settings"));
const StartPage = lazy(() => import("../pages/start"));
const ExternalPage = lazy(() => import("../pages/external"));
const BlockScreen = lazy(() => import("../blocks"));

// ---------------------------------------------------------------- shell slots

type Slots = {
  /** Drawn at the start of every page header, e.g. the phone's menu button. */
  leading?: ReactNode;
  /** Drawn at the end of every page header, e.g. the phone's search button. */
  trailing?: ReactNode;
};
const SlotsContext = createContext<Slots>({});

// ---------------------------------------------------------------- back and forward

/** Back and Forward through everything the person has opened: pages, peeks, workspaces. */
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
  inline,
  leading,
  children,
  below,
  className,
}: {
  title: ReactNode;
  /** Takes the place of the shell's own control at the start, e.g. Back in place of the menu. */
  leading?: ReactNode;
  icon?: ReactNode;
  /** Drawn straight after the title, e.g. the views of Home. */
  inline?: ReactNode;
  /** Quieter text before the title, e.g. the block name. */
  crumbs?: ReactNode[];
  /** Actions on the right. */
  children?: ReactNode;
  below?: ReactNode;
  className?: string;
}) {
  const slots = useContext(SlotsContext);
  return (
    <>
      <header className={cn("shrink-0", below !== undefined && "border-b border-hair", className)}>
        <div
          className={cn(
            "flex h-(--head-h) items-center gap-2 pr-3 pl-(--space-4) max-sm:px-1",
            below === undefined && "border-b border-hair",
          )}
        >
          {leading ?? slots.leading}
          <div className="flex min-w-0 items-center gap-2 text-sm">
            {icon}
            {crumbs?.map((crumb, index) => (
              // oxlint-disable-next-line react/no-array-index-key
              <span key={index} className="flex shrink-0 items-center gap-2 text-text-2">
                {crumb}
                <span aria-hidden className="text-hair-3">
                  /
                </span>
              </span>
            ))}
            <h1 className="truncate font-semibold max-sm:text-base">{title}</h1>
            {inline}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-1.5">
            {children}
            {slots.trailing}
          </div>
        </div>
        {below}
      </header>
      <StaleNotice />
      <OwnerNotice />
    </>
  );
}

/**
 * The header of a place that belongs to the shell. The rail and the tabs already say which page
 * it is, so there it names the workspace and leads to the others. On a phone, where neither is in
 * sight, it is the page's title.
 */
export function ShellHeader({
  title,
  always = false,
}: {
  title?: string;
  /** The page is one of several in a list, so it is named on every device. */
  always?: boolean;
}) {
  const phone = useDevice() === "phone";
  const named = title !== undefined && (always || phone);
  return (
    <PageHeader
      title={named ? title : <span className="sr-only">{title ?? "Home"}</span>}
      inline={named ? undefined : <WorkspaceTitle />}
    />
  );
}

// ---------------------------------------------------------------- marks

/** The mark of a place, for tabs and the title bar. */
export function PlaceIcon({ place, block }: { place: Place; block: Block | undefined }) {
  if (place.kind === "home") return <Home className="size-3.5 shrink-0" />;
  if (place.kind === "start") return <Flag className="size-3.5 shrink-0" />;
  if (place.kind === "inbox") return <Inbox className="size-3.5 shrink-0" />;
  if (place.kind === "help") return <CircleHelp className="size-3.5 shrink-0" />;
  return block ? <BlockIcon block={block} className="size-3.5" /> : null;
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
  const phone = useDevice() === "phone";
  const blocks = useBlocks();
  const ws = useProto((s) => s.ws);
  const block = blocks.find((entry) => entry.id === place.block);
  if (!block) {
    return (
      <>
        <ShellHeader title="Block unavailable" />
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-(--space-4) p-6 text-center">
          <div className="flex flex-col gap-1.5">
            <h2 className="type-title text-lg">Block unavailable</h2>
            <p className="text-pretty text-text-2">
              It may have been removed, or be in another workspace.
            </p>
          </div>
          <Button variant="outline" onClick={() => go("home")}>
            Go Home
          </Button>
        </div>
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
  const crm = block.id === "crm";
  return (
    <>
      <PageHeader
        icon={<BlockIcon block={block} className="text-icon" />}
        crumbs={
          crm && phone
            ? []
            : record
              ? [block.name, ...(section ? [section.name] : [])]
              : section
                ? [block.name]
                : []
        }
        title={record ? record.title : (section?.name ?? block.name)}
        inline={crm && !record ? <HeaderViews page={section?.id ?? ""} /> : undefined}
      >
        {record ? crm && <Stepper of={record.ref} page /> : !(crm && phone) && <ViewDefaultMenu />}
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
  if (place.kind === "help") {
    return (
      <Guard name="help">
        <HelpPage page={place.page} />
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
  // In a window of its own it makes way for any other, and is there again after it.
  const away = useProto((s) => s.overlay !== null || s.settings !== null);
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
      <Dialog open onOpenChange={(open) => !open && !away && closePeek()}>
        <DialogContent
          showCloseButton={false}
          away={away}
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
      className="sheet-in flex w-[26rem] max-w-[46%] shrink-0 flex-col border-l border-hair bg-panel @max-[46rem]/body:absolute @max-[46rem]/body:inset-y-0 @max-[46rem]/body:right-0 @max-[46rem]/body:z-20 @max-[46rem]/body:max-w-full @max-[46rem]/body:shadow-(--sh-pop)"
    >
      {view("peek")}
    </aside>
  );
}

// ---------------------------------------------------------------- settings as a window

/**
 * Settings in a window over the dimmed app, and over all of it on a phone. The page underneath
 * stays where it was, and closing is the way back.
 */
function SettingsWindow() {
  if (!useProto((s) => s.settings !== null)) return null;
  return (
    <Guard name="settings" quiet>
      <Settings />
    </Guard>
  );
}

// ---------------------------------------------------------------- content

export function Content({
  leading,
  trailing,
  className,
}: {
  leading?: ReactNode;
  trailing?: ReactNode;
  className?: string;
}) {
  return (
    <SlotsContext.Provider value={{ leading, trailing }}>
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}>
        <div className="@container/body relative flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <Page />
          </main>
          <Peek />
        </div>
      </div>
      <SettingsWindow />
    </SlotsContext.Provider>
  );
}
