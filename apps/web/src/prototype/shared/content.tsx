// PROTOTYPE ONLY. Everything the shell does NOT own: the page for the current place, the side view
// of a record and the settings window. The shell renders <Content /> once and draws only its navigation
// around it.
import { ArrowLeft, ArrowRight, CircleHelp, Flag, Home, Inbox } from "lucide-react";
import {
  Component,
  createContext,
  lazy,
  Suspense,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { cn } from "@/lib/utils";

import { Stepper } from "../blocks/crm/header";
import { recordIn, useCrm } from "../blocks/crm/model";
import { findRecord, type Block } from "../data";
import {
  closePeek,
  go,
  historyStep,
  leaveRecord,
  useBlocks,
  useDevice,
  useHistory,
  usePlace,
  type Place,
} from "../nav";
import { store, useProto } from "../state";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Sheet, SheetContent, SheetTitle } from "../ui/sheet";
import { Skeleton } from "../ui/skeleton";
import { Edge } from "./edge";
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

/** Back and Forward through everything the person has opened: pages, side views, workspaces. */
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
        // A phone has no title bar, so the way back stands here in place of the menu.
        leading={
          phone && place.record ? (
            <Button
              variant="ghost"
              size="icon"
              aria-label="Back"
              onClick={leaveRecord}
              className="text-icon hover:text-foreground"
            >
              <ArrowLeft />
            </Button>
          ) : undefined
        }
      >
        {record && <Stepper of={record.ref} page />}
      </PageHeader>
      <div data-keep="page" className="flex min-h-0 flex-1 flex-col overflow-auto">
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

// ---------------------------------------------------------------- the side view

/** The side view is no narrower than this, and leaves the page at least that much. */
const BESIDE_MIN = 384;
const BESIDE_MAX = 720;
const REST = 352;

/**
 * One record beside the page. In a body too narrow for both it lies over the page, and on a phone
 * it comes from below.
 */
function SideView() {
  const ref = useProto((s) => s.peek);
  const ws = useProto((s) => s.ws);
  const device = useDevice();
  // Whoever comes back finds it open, so it does not slide in again.
  const still = useProto((s) => s.returned);
  const gone = recordIn(useCrm(), ref ?? undefined)?.deleted !== undefined;
  useEffect(() => {
    // It went to the trash, here or on its own page.
    if (gone) closePeek();
  }, [gone]);
  if (!ref || gone) return null;
  const record = findRecord(ws, ref);
  const view = (
    <Guard name={`peek-${ref}`}>
      <RecordView recordRef={ref} mode="peek" />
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
          {view}
        </SheetContent>
      </Sheet>
    );
  }
  return <Beside still={still}>{view}</Beside>;
}

function Beside({ still, children }: { still: boolean; children: ReactNode }) {
  const stored = useProto((s) => s.besideWidth);
  const box = useRef<HTMLElement>(null);
  const [size, setSize] = useState({ own: BESIDE_MIN, body: 0 });
  // Only how it came in counts, not what happens while it is open.
  const [arrives] = useState(!still);
  useLayoutEffect(() => {
    const own = box.current;
    const body = own?.parentElement;
    if (!own || !body) return;
    const measure = () => setSize({ own: own.offsetWidth, body: body.clientWidth });
    const observer = new ResizeObserver(measure);
    observer.observe(own);
    observer.observe(body);
    measure();
    return () => observer.disconnect();
  }, []);
  const over = size.body < BESIDE_MIN + REST;
  return (
    <aside
      ref={box}
      aria-label="Side view"
      style={stored === null ? undefined : { width: stored }}
      className={cn(
        "flex w-(--beside-w) max-w-[calc(100cqw-22rem)] shrink-0 border-l border-hair bg-panel @max-[46rem]/body:absolute @max-[46rem]/body:inset-y-0 @max-[46rem]/body:right-0 @max-[46rem]/body:z-20 @max-[46rem]/body:max-w-[calc(100cqw-3rem)] @max-[46rem]/body:shadow-(--sh-pop)",
        arrives && "sheet-in",
      )}
    >
      <Edge
        label="Resize the side view"
        of="right"
        width={size.own}
        min={Math.min(BESIDE_MIN, size.own)}
        max={Math.min(BESIDE_MAX, Math.max(size.own, size.body - (over ? 48 : REST)))}
        onWidth={(next) => store.set({ besideWidth: next })}
      />
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">{children}</div>
    </aside>
  );
}

// ---------------------------------------------------------------- the same place again

type Left = { scroll: Map<string, [number, number]>; focus: string | null };

/** What of the page had the keyboard, in words that find it again. */
function focused(): string | null {
  const now = document.activeElement;
  if (!now?.closest("main")) return null;
  const card = now.closest<HTMLElement>("[data-card]")?.dataset.card;
  if (card) return `[data-card="${CSS.escape(card)}"]`;
  const task = now.closest<HTMLElement>("[data-task-row]")?.dataset.taskRow;
  if (task) return `[data-task-row="${CSS.escape(task)}"]`;
  const name = now.closest<HTMLElement>("[data-record-name]")?.dataset.recordName;
  if (name) return `[data-record-name="${CSS.escape(name)}"]`;
  return now.closest("[data-crm-grid]") ? "[data-crm-grid]" : null;
}

/**
 * Back, Forward and Escape lead to a page as it was left. Whatever scrolls says who it is with
 * `data-keep`, and what else a page wants to find again it keeps with `useHeldState`.
 */
function useSamePlace() {
  const entry = useProto((s) => s.histIndex);
  const returned = useProto((s) => s.returned);
  useEffect(
    () =>
      store.hold("place", (): Left => {
        const scroll = new Map<string, [number, number]>();
        for (const each of document.querySelectorAll<HTMLElement>("[data-keep]"))
          scroll.set(each.dataset.keep ?? "", [each.scrollTop, each.scrollLeft]);
        return { scroll, focus: focused() };
      }),
    [],
  );
  useLayoutEffect(() => {
    const place = returned ? (store.recall("place") as Left | undefined) : undefined;
    if (!place) return;
    const waiting = new Map(place.scroll);
    let { focus } = place;
    let tries = 0;
    let frame = 0;
    const put = () => {
      for (const [name, [top, left]] of waiting) {
        const each = document.querySelector<HTMLElement>(`[data-keep="${CSS.escape(name)}"]`);
        if (!each) continue;
        each.scrollTop = top;
        each.scrollLeft = left;
        if (Math.abs(each.scrollTop - top) < 2 && Math.abs(each.scrollLeft - left) < 2)
          waiting.delete(name);
      }
      const target = focus ? document.querySelector<HTMLElement>(`main ${focus}`) : null;
      if (target) {
        target.focus({ preventScroll: true });
        focus = null;
      }
      tries += 1;
      // A part that is still loading gets a moment, and whoever scrolls first has the say.
      if ((waiting.size > 0 || focus) && tries < 40) frame = requestAnimationFrame(put);
    };
    const stop = () => cancelAnimationFrame(frame);
    put();
    for (const what of ["wheel", "pointerdown", "keydown"] as const)
      window.addEventListener(what, stop, { once: true, passive: true });
    return () => {
      stop();
      for (const what of ["wheel", "pointerdown", "keydown"] as const)
        window.removeEventListener(what, stop);
    };
  }, [entry, returned]);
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
  useSamePlace();
  return (
    <SlotsContext.Provider value={{ leading, trailing }}>
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col", className)}>
        <div className="@container/body relative flex min-h-0 flex-1">
          <main className="flex min-w-0 flex-1 flex-col">
            <Page />
          </main>
          <SideView />
        </div>
      </div>
      <SettingsWindow />
    </SlotsContext.Provider>
  );
}
