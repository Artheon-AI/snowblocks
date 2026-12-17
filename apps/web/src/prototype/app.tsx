// PROTOTYPE ONLY. "What should the Snowblocks shell be?"
// Seven shells over the same synthetic day, switchable live, with a panel of tweaks.
//
// The page has two layers. The outer page (Stage) is prototype chrome: the bar at the bottom
// and the tweaks panel. The app itself (Surface) is drawn in an iframe so it has a real viewport
// of its own, which makes the phone and tablet sizes honest. Both share one store.
import { lazy, useEffect, useRef, type ComponentType, type LazyExoticComponent } from "react";
import { toast } from "sonner";

import { EXTERNAL_APPS, WORKSPACES } from "./data";
import { cn } from "@/lib/utils";

import { Stage } from "./controls";
import {
  closeOverlay,
  closePeek,
  closeSettings,
  go,
  observeSurface,
  openOverlay,
  openSettings,
  switchWorkspace,
  useDevice,
  useWorkspace,
} from "./nav";
import { Guard } from "./shared/content";
import { CommandPalette, ConnectionBanner } from "./shared/menus";
import { WorkspaceRail, WorkspaceStrip } from "./shared/workspace-menu";
import { isEmbedded, SHELL_IDS, store, useProto, type ShellId } from "./state";
import { useTweak } from "./tweaks";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { Toaster } from "./ui/sonner";
import { TooltipProvider } from "./ui/tooltip";

const SHELL_COMPONENTS: Record<ShellId, LazyExoticComponent<ComponentType>> = {
  sidebar: lazy(() => import("./shells/sidebar")),
  rail: lazy(() => import("./shells/rail")),
  tabbed: lazy(() => import("./shells/tabbed")),
  topbar: lazy(() => import("./shells/topbar")),
  launcher: lazy(() => import("./shells/launcher")),
  queue: lazy(() => import("./shells/queue")),
  dock: lazy(() => import("./shells/dock")),
};

const Settings = lazy(() => import("./pages/settings"));
const Setup = lazy(() => import("./pages/setup"));
const Overlays = lazy(() => import("./pages/overlays"));

const query = new URLSearchParams(window.location.search);
const bare = isEmbedded || query.has("bare");
/** The desktop host forbids frames, so there the app is drawn inside the prototype chrome. */
const inline = globalThis.__SNOWBLOCKS_RUNTIME_TARGET__ !== undefined || query.has("inline");

export default function PrototypeApp() {
  useEffect(() => {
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

export function cycleShell(step: number): void {
  const current = SHELL_IDS.indexOf(store.get().shell);
  const next = SHELL_IDS[(current + step + SHELL_IDS.length) % SHELL_IDS.length] as ShellId;
  store.set({ shell: next });
}

/** Keys shared by the app and the prototype chrome. */
function usePrototypeKeys() {
  useEffect(() => {
    let pendingG = 0;
    const onKey = (event: KeyboardEvent) => {
      const command = event.metaKey || event.ctrlKey;
      if (command && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (store.get().overlay === "palette") closeOverlay();
        else openOverlay("palette");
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
      if (event.key === "[") cycleShell(-1);
      else if (event.key === "]") cycleShell(1);
      else if (event.key === "\\") store.set((s) => ({ panel: !s.panel }));
      else if (!bare && event.key === "ArrowLeft") cycleShell(-1);
      else if (!bare && event.key === "ArrowRight") cycleShell(1);
      else if (event.key === "Escape") {
        const s = store.get();
        if (s.overlay === null && s.peek !== null) closePeek();
      } else if (event.key === "g") pendingG = Date.now();
      else if (Date.now() - pendingG < 900) {
        pendingG = 0;
        if (event.key === "h") go("home");
        if (event.key === "i") go("inbox");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** Things that happen "to" the person and are announced the same way in every shell. */
function useAnnouncements() {
  const handoff = useProto((s) => s.handoff);
  const arrivals = useProto((s) => s.simulatedArrivals);
  const device = useDevice();
  useEffect(() => {
    if (!handoff) return;
    const app = EXTERNAL_APPS[handoff.block];
    if (!app?.external) return;
    const where =
      device === "phone"
        ? app.external.phoneApp
          ? `the ${app.name} app`
          : "your phone's browser"
        : "your browser";
    toast(`${app.name} opened in ${where}`, {
      description: `${app.external.host}, signed in as ${app.external.account}`,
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
  const settings = useProto((s) => s.settings);
  const overlay = useProto((s) => s.overlay);
  const theme = useTweak("theme");
  const cue = useTweak("ws-cue");
  const switcher = useTweak("ws-switch");
  const settingsLayout = useTweak("settings");
  const device = useDevice();
  const { workspace } = useWorkspace();
  useAnnouncements();

  useEffect(() => {
    const root = document.documentElement;
    root.classList.toggle("dark", theme === "dark");
    root.dataset.wsCue = cue;
    root.style.setProperty("--ws-hue", String(workspace.hue));
  }, [theme, cue, workspace.hue]);

  const surface = useRef<HTMLDivElement>(null);
  useEffect(() => (surface.current ? observeSurface(surface.current) : undefined), []);

  const Shell = SHELL_COMPONENTS[shell];
  const takeover = settings !== null && settingsLayout === "mode";
  const phone = device === "phone";

  return (
    <TooltipProvider delay={350}>
      <div
        ref={surface}
        className={cn(
          "flex flex-col overflow-hidden bg-background text-sm text-foreground antialiased",
          fill ? "h-full" : "h-dvh",
        )}
      >
        <ConnectionBanner />
        {switcher === "strip" && !phone && <WorkspaceStrip />}
        <div className="flex min-h-0 flex-1">
          {switcher === "rail" && !phone && shell !== "rail" && <WorkspaceRail />}
          <div className="relative flex min-w-0 flex-1 flex-col">
            {overlay === "setup" ? (
              <Guard name="setup">
                <Setup />
              </Guard>
            ) : takeover ? (
              <Guard name="settings-mode">
                <Settings layout="mode" />
              </Guard>
            ) : (
              <Guard name={shell}>
                <Shell />
              </Guard>
            )}
          </div>
        </div>
      </div>
      <CommandPalette />
      <Dialog
        open={settings !== null && settingsLayout === "dialog"}
        onOpenChange={(open) => !open && closeSettings()}
      >
        <DialogContent className="flex h-[min(86dvh,46rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogTitle className="sr-only">Settings</DialogTitle>
          <Guard name="settings-dialog">
            <Settings layout="dialog" />
          </Guard>
        </DialogContent>
      </Dialog>
      <Guard name="overlays" quiet>
        <Overlays />
      </Guard>
      <Toaster theme={theme === "dark" ? "dark" : "light"} position="bottom-right" />
    </TooltipProvider>
  );
}
