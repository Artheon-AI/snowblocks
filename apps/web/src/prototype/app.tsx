// PROTOTYPE ONLY. "What should the Snowblocks shell be?"
// One shell in one design. The panel only changes what you look at.
//
// The page has two layers. The outer page (Stage) is prototype chrome: the bar at the bottom
// and the tweaks panel. The app itself (Surface) is drawn in an iframe so it has a real viewport
// of its own, which makes the phone and tablet sizes honest. Both share one store.
import {
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentType,
  type LazyExoticComponent,
} from "react";
import { toast } from "sonner";

import { WORKSPACES } from "./data";
import { cn } from "@/lib/utils";

import "./fonts";
import { Stage } from "./controls";
import {
  blocksOf,
  closeOverlay,
  closePeek,
  closeSettings,
  go,
  historyStep,
  leaveRecord,
  stepBlock,
  stepPage,
  observeSurface,
  openOverlay,
  openSearch,
  openSettings,
  parseAt,
  switchWorkspace,
  useDevice,
  useRole,
} from "./nav";
import { useSetupOpen } from "./pages/start-model";
import { Guard } from "./shared/content";
import { Notices } from "./shared/notices";
import { CommandPalette } from "./shared/palette";
import { isEmbedded, store, useProto, type ShellId } from "./state";
import { useAddress } from "./shared/address";
import { setTweak, useDark, useTweak } from "./tweaks";
import { Toaster } from "./ui/sonner";
import { TooltipProvider } from "./ui/tooltip";

const SHELL_COMPONENTS: Record<ShellId, LazyExoticComponent<ComponentType>> = {
  rail: lazy(() => import("./shells/rail")),
};

const Entry = lazy(() => import("./pages/entry"));
const Setup = lazy(() => import("./pages/setup"));
const Overlays = lazy(() => import("./pages/overlays"));

const query = new URLSearchParams(window.location.search);
const bare = isEmbedded || query.has("bare");
/** The desktop host forbids frames, so there the app is drawn inside the prototype chrome. */
const inline = globalThis.__SNOWBLOCKS_RUNTIME_TARGET__ !== undefined || query.has("inline");

export default function PrototypeApp() {
  // Before the children's effects, which measure what the tokens under this class draw.
  useLayoutEffect(() => {
    document.documentElement.classList.add("proto-doc");
    return () => document.documentElement.classList.remove("proto-doc");
  }, []);
  usePrototypeKeys();
  return bare ? <Surface /> : <Stage inline={inline ? <Surface fill /> : undefined} />;
}

function isTyping(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable ||
      target.closest("input, textarea, select, [role='textbox'], [cmdk-input]") !== null)
  );
}

/** Something stands over the page: a menu, a picker or a window. */
const floats = () =>
  document.querySelector(
    "[role=menu], [role=listbox], [role=dialog], [role=alertdialog], [data-slot=popover-content]",
  ) !== null;

/** Keys shared by the app and the prototype chrome. */
function usePrototypeKeys() {
  const dark = useDark();
  useEffect(() => {
    let pendingG = 0;
    const onKey = (event: KeyboardEvent) => {
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === "k") {
        event.preventDefault();
        // ⌘K again closes it.
        if (store.get().overlay === "palette") closeOverlay();
        else openOverlay("palette");
        return;
      }
      // ⌘[ and ⌘] step through history, as in a browser or Notion.
      if (command && (event.key === "[" || event.key === "]")) {
        event.preventDefault();
        historyStep(event.key === "[" ? -1 : 1);
        return;
      }
      // Keys for the rail and the page list.
      if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
        if (isTyping(event.target)) return;
        event.preventDefault();
        const by = event.key === "ArrowUp" ? -1 : 1;
        if (command) stepBlock(by);
        else stepPage(by);
        return;
      }
      if (command && event.key === ",") {
        event.preventDefault();
        if (store.get().settings === null) openSettings();
        else closeSettings();
        return;
      }
      if (event.ctrlKey && !event.metaKey && /^[1-9]$/.test(event.key)) {
        const workspace = WORKSPACES[Number(event.key) - 1];
        if (workspace) {
          event.preventDefault();
          switchWorkspace(workspace.id);
        }
        return;
      }
      if (command || event.altKey || isTyping(event.target)) return;
      if (event.key === "\\") store.set((s) => ({ panel: !s.panel }));
      // 0 flips the theme, to judge light and dark side by side.
      else if (event.key === "0") {
        setTweak("theme", dark ? "light" : "dark");
      } else if (event.key === "/" && store.get().overlay === null) {
        event.preventDefault();
        openSearch();
      } else if (event.key === "Escape") {
        const s = store.get();
        const place = parseAt(s.at);
        // A menu that is open takes the first Escape for itself.
        if (event.defaultPrevented || s.overlay !== null || s.settings !== null || floats()) return;
        if (s.peek !== null) closePeek();
        else if (place.kind === "block" && place.record) leaveRecord();
      } else if (event.key === "g") pendingG = Date.now();
      else if (Date.now() - pendingG < 900) {
        pendingG = 0;
        if (event.key === "h") go("home");
        if (event.key === "i") go("inbox");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dark]);
}

/** Things that happen "to" the person and are announced the same way in every shell. */
function useAnnouncements() {
  const handoff = useProto((s) => s.handoff);
  const arrivals = useProto((s) => s.simulatedArrivals);
  const device = useDevice();
  useEffect(() => {
    if (!handoff) return;
    const block = blocksOf(store.get()).find((entry) => entry.id === handoff.block);
    if (!block?.external) return;
    const where = device === "phone" ? "its app or your browser" : "your browser";
    toast(`${block.name} opened in ${where}`, {
      description: block.external.host,
      id: "handoff",
    });
  }, [handoff, device]);
  useEffect(() => {
    if (arrivals === 0) return;
    toast("Meeting follow-up needs you", {
      description: "Send the recap of today's call to Halden Robotics?",
      action: { label: "Open", onClick: () => go("inbox/n-sim-approval") },
      id: "arrival",
    });
  }, [arrivals]);
}

/** The app as the person sees it. */
function Surface({ fill = false }: { fill?: boolean }) {
  const shell = useProto((s) => s.shell);
  const setupOpen = useSetupOpen();
  const entryOpen = useProto((s) => s.overlay?.startsWith("entry/") ?? false);
  // Written onto the instance (shared/address.tsx), so everything below draws again with it.
  useAddress();
  const dark = useDark();
  // A phone keeps Default, whose targets grow to the size of a finger there.
  const device = useDevice();
  const phone = device === "phone";
  const chosen = useTweak("look");
  const viewer = useRole() === "Viewer";
  const look = !phone && chosen === "compact" ? "compact" : "default";
  useAnnouncements();

  // Before paint, so a reload never shows the other look first.
  useLayoutEffect(() => {
    document.documentElement.dataset.look = look;
    document.documentElement.dataset.device = device;
    document.documentElement.toggleAttribute("data-looks-only", viewer);
    return () => {
      delete document.documentElement.dataset.look;
      delete document.documentElement.dataset.device;
      delete document.documentElement.dataset.looksOnly;
    };
  }, [look, device, viewer]);

  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);

  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => (surface.current ? observeSurface(surface.current) : undefined), []);

  const Shell = SHELL_COMPONENTS[shell];

  return (
    <TooltipProvider delay={350}>
      <div
        ref={surface}
        className={cn(
          "flex flex-col overflow-hidden bg-frame text-sm text-foreground",
          fill ? "h-full" : "h-dvh",
        )}
      >
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
          {entryOpen ? (
            <Guard name="entry">
              <Entry />
            </Guard>
          ) : setupOpen ? (
            <Guard name="setup">
              <Setup />
            </Guard>
          ) : (
            <Guard name={shell}>
              <Shell />
              <Notices />
            </Guard>
          )}
        </div>
      </div>
      <CommandPalette />
      <Guard name="overlays" quiet>
        <Overlays />
      </Guard>
      <Toaster theme={dark ? "dark" : "light"} position="bottom-right" />
    </TooltipProvider>
  );
}
