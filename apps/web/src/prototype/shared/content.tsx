// PROTOTYPE ONLY. Everything the shell does NOT own: the page for the current place, the record
// peek and the settings window. The shell renders <Content /> once and draws only its navigation
// around it.
import { ViewDefaultMenu } from "./open-mode";
import { ArrowLeft, ArrowRight, Flag, Home, Inbox, X } from "lucide-react";
import { Component, createContext, lazy, Suspense, useContext, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord, type Block } from "../data";
import {
  closePeek,
  closeSettings,
  go,
  historyStep,
  useBlocks,
  useDevice,
  useHistory,
  usePlace,
  useSettingsForm,
  type Place,
} from "../nav";
import { useProto } from "../state";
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
    <header className={cn("shrink-0 border-b bg-background", className)}>
      <div className="flex h-12 items-center gap-2 px-3">
        {leading ?? slots.leading}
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
          {inline}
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

// ---------------------------------------------------------------- marks

/** The mark of a place, for tabs and the title bar. */
export function PlaceIcon({ place, block }: { place: Place; block: Block | undefined }) {
  if (place.kind === "home") return <Home className="size-3.5 shrink-0" />;
  if (place.kind === "start") return <Flag className="size-3.5 shrink-0" />;
  if (place.kind === "inbox") return <Inbox className="size-3.5 shrink-0" />;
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
  const settingsOpen = useSettingsForm() === "page";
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

// ---------------------------------------------------------------- settings as a window

/**
 * Settings in a window over the dimmed app, as Discord's User Settings and Notion's are. The
 * page underneath stays where it was, and closing is the way back.
 */
function SettingsWindow() {
  if (useSettingsForm() !== "window") return null;
  return (
    <Dialog open onOpenChange={(next) => !next && closeSettings()}>
      <DialogContent
        showCloseButton={false}
        className="flex h-[min(88dvh,52rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(72rem,calc(100vw-5rem))]"
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <SlotsContext.Provider
          value={{
            trailing: (
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label="Close settings"
                title="Close  Esc"
                onClick={closeSettings}
                className="-mr-1 text-muted-foreground"
              >
                <X />
              </Button>
            ),
          }}
        >
          <Guard name="settings">
            <Settings />
          </Guard>
        </SlotsContext.Provider>
      </DialogContent>
    </Dialog>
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
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-background", className)}>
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
