// PROTOTYPE ONLY. The settings window: a scope switch (You, Workspace, Snowblocks instance) above
// the pages of the scope you are in. Pages marked `later` wait for native blocks or V2 and show only
// with the tweak "Later too". Their bodies are in settings-you.tsx, settings-workspace.tsx,
// settings-team.tsx, settings-address.tsx and settings-instance.tsx, built from settings-parts.tsx.
import { Laptop, Server, Settings as SettingsIcon, X } from "lucide-react";
import { useEffect, useMemo, useRef, type ComponentType, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { closeSettings, openSettings, useAdministrator, useManages, useWorkspace } from "../nav";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog";
import { AgentsPage } from "./settings-agents";
import {
  AccessPage,
  BackupsPage,
  HealthPage,
  OverviewPage,
  WorkspacesPage,
} from "./settings-instance";
import { AutomationsPage, BlocksPage, GeneralPage, PluginsPage } from "./settings-workspace";
import { AccountPage, NotificationsPage, PreferencesPage } from "./settings-you";

// ---------------------------------------------------------------- navigation model

type ScopeId = "you" | "workspace" | "instance";

type PageDef = {
  /** "scope/page", the value of `settings` in the store. */
  path: string;
  label: string;
  Body: ComponentType;
  /** Not part of the workspace polish. */
  later?: boolean;
};

const PAGES: Record<ScopeId, PageDef[]> = {
  you: [
    { path: "you/account", label: "Account", Body: AccountPage },
    { path: "you/preferences", label: "Preferences", Body: PreferencesPage, later: true },
    { path: "you/notifications", label: "Notifications", Body: NotificationsPage, later: true },
    { path: "you/agents", label: "Agents", Body: AgentsPage },
  ],
  workspace: [
    { path: "workspace/general", label: "General", Body: GeneralPage },
    { path: "workspace/blocks", label: "Blocks", Body: BlocksPage },
    { path: "workspace/plugins", label: "Plugins", Body: PluginsPage, later: true },
    { path: "workspace/automations", label: "Automations", Body: AutomationsPage, later: true },
  ],
  instance: [
    { path: "instance/overview", label: "Overview", Body: OverviewPage },
    { path: "instance/access", label: "Access", Body: AccessPage, later: true },
    { path: "instance/workspaces", label: "Workspaces", Body: WorkspacesPage, later: true },
    { path: "instance/health", label: "Health and storage", Body: HealthPage, later: true },
    { path: "instance/backups", label: "Backups", Body: BackupsPage, later: true },
  ],
};
/** Links to a part of a page. */
const PARTS: Record<string, string> = {
  "instance/address": "instance/overview",
  "instance/version": "instance/overview",
};

type ScopeView = { id: ScopeId; label: string; mark: ReactNode; pages: PageDef[] };

const MARK =
  "grid size-4 shrink-0 place-items-center text-[9px] font-semibold uppercase max-sm:hidden";

function useSettingsNav() {
  const stored = useProto((s) => s.settings);
  const { workspace, instance } = useWorkspace();
  const administrator = useAdministrator();
  const manages = useManages();
  const lastByScope = useRef<Partial<Record<ScopeId, string>>>({});
  const path = PARTS[stored ?? ""] ?? stored;
  const later = useTweak("pages") === "later";
  const { name } = workspace;
  const { kind, account } = instance;

  const scopes = useMemo((): ScopeView[] => {
    const now = (pages: PageDef[]) => pages.filter((page) => later || !page.later);
    const InstanceIcon = kind === "local" ? Laptop : Server;
    return [
      {
        id: "you",
        label: "You",
        mark: (
          <span aria-hidden className={cn(MARK, "rounded-full bg-(--wash-press)")}>
            {Array.from(account.username)[0]}
          </span>
        ),
        pages: now(PAGES.you),
      },
      {
        id: "workspace",
        label: "Workspace",
        mark: (
          <span aria-hidden className={cn(MARK, "swatch rounded-sm")}>
            {Array.from(name)[0]}
          </span>
        ),
        // An Editor or Viewer sees who is here. The rest is for whoever manages the workspace.
        pages: manages ? now(PAGES.workspace) : PAGES.workspace.slice(0, 1),
      },
      {
        id: "instance",
        label: "Snowblocks instance",
        mark: <InstanceIcon aria-hidden className="size-4 max-sm:hidden" />,
        pages: administrator ? now(PAGES.instance) : PAGES.instance.slice(0, 1),
      },
    ];
  }, [name, kind, account.username, administrator, manages, later]);

  const first = scopes[0] as ScopeView;
  const scope =
    scopes.find((entry) => entry.pages.some((page) => page.path === path)) ??
    scopes.find((entry) => path?.startsWith(`${entry.id}/`)) ??
    first;
  const page = scope.pages.find((entry) => entry.path === path) ?? (scope.pages[0] as PageDef);
  useEffect(() => {
    lastByScope.current[scope.id] = page.path;
  }, [scope.id, page.path]);
  const select = (target: ScopeView) => {
    const last = lastByScope.current[target.id];
    const known = target.pages.some((entry) => entry.path === last);
    openSettings(known && last ? last : (target.pages[0] as PageDef).path);
  };
  return { scopes, scope, page, select };
}

// ---------------------------------------------------------------- the window

/** A scope's pages: a column beside the page, or a strip above it where there is no room. */
function Pages({ scope, current }: { scope: ScopeView; current: string }) {
  if (scope.pages.length < 2) return null;
  return (
    <nav
      aria-label={`${scope.label} pages`}
      className="flex shrink-0 gap-0.5 overflow-x-auto border-hair px-3 py-(--space-1-5) no-scrollbar max-md:border-b md:w-52 md:flex-col md:overflow-y-auto md:border-r md:px-2 md:py-(--space-3)"
    >
      {scope.pages.map((page) => (
        <button
          key={page.path}
          type="button"
          aria-current={page.path === current ? "page" : undefined}
          onClick={() => openSettings(page.path)}
          className="flex h-(--row-h) shrink-0 items-center rounded-lg px-2.5 text-left whitespace-nowrap text-text-2 hover:bg-(--wash-hover) hover:text-foreground aria-[current=page]:bg-(--wash-on) aria-[current=page]:font-medium aria-[current=page]:text-foreground"
        >
          {page.label}
        </button>
      ))}
    </nav>
  );
}

export default function SettingsWindow() {
  const { scopes, scope, page, select } = useSettingsNav();
  const strip = useRef<HTMLElement>(null);
  useEffect(() => {
    strip.current
      ?.querySelector('[aria-current="true"]')
      ?.scrollIntoView({ inline: "nearest", block: "nearest" });
  }, [scope.id]);
  // A window opened from here takes its place, and closing that one leads back.
  const away = useProto((s) => s.overlay !== null);
  return (
    <Dialog open onOpenChange={(next) => !next && !away && closeSettings()}>
      <DialogContent
        showCloseButton={false}
        away={away}
        className="flex h-dvh max-w-full flex-col gap-0 overflow-hidden p-0 max-sm:rounded-none max-sm:border-0 sm:h-[min(88dvh,52rem)] sm:max-w-[min(72rem,calc(100vw-5rem))]"
      >
        <header className="flex h-(--head-h) shrink-0 items-center justify-between px-(--space-4)">
          <DialogTitle className="flex items-center gap-2 text-sm font-semibold">
            <SettingsIcon className="size-4 text-icon" />
            Settings
          </DialogTitle>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close settings"
            title="Close  Esc"
            onClick={closeSettings}
          >
            <X />
          </Button>
        </header>
        <nav
          ref={strip}
          aria-label="Settings scope"
          className="flex shrink-0 items-center overflow-x-auto border-b border-hair px-[calc(var(--space-4)-8px)] no-scrollbar"
        >
          {scopes.map((entry) => (
            <button
              key={entry.id}
              type="button"
              aria-current={entry.id === scope.id}
              onClick={() => select(entry)}
              className="relative flex h-(--strip-h) shrink-0 items-center gap-1.5 px-2.5 text-text-2 hover:text-foreground aria-[current=true]:font-medium aria-[current=true]:text-foreground aria-[current=true]:after:absolute aria-[current=true]:after:inset-x-2.5 aria-[current=true]:after:bottom-0 aria-[current=true]:after:h-0.5 aria-[current=true]:after:bg-foreground max-sm:px-1.5 max-sm:aria-[current=true]:after:inset-x-1.5"
            >
              {entry.mark}
              {entry.label}
            </button>
          ))}
        </nav>
        <div className="flex min-h-0 flex-1 flex-col md:flex-row">
          <Pages scope={scope} current={page.path} />
          <div
            key={page.path}
            className="min-h-0 min-w-0 flex-1 overflow-y-auto px-4 py-5 sm:px-(--space-6) sm:py-(--space-7)"
          >
            <article
              aria-label={page.label}
              className="mx-auto flex max-w-[39rem] flex-col gap-(--space-7)"
            >
              <page.Body />
            </article>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
