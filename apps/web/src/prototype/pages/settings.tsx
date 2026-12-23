// PROTOTYPE ONLY. Settings: a scope switch (You, Workspace, Snowblocks instance) above the pages of the scope
// you are in. The page bodies are in settings-you.tsx, settings-workspace.tsx and
// settings-instance.tsx, built from the pieces in settings-parts.tsx.
import { ChevronLeft, ChevronRight, Laptop, Server, Settings as SettingsIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { openSettings, useDevice, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { AccountsPage, OverviewPage, UpdatesPage, WorkspacesPage } from "./settings-instance";
import {
  AutomationsPage,
  BlocksPage,
  ConnectionsPage,
  GeneralPage,
  MembersPage,
  PluginsPage,
} from "./settings-workspace";
import {
  AgentsPage,
  InstancesPage,
  NotificationsPage,
  PreferencesPage,
  ProfilePage,
  ShortcutsPage,
} from "./settings-you";

// ---------------------------------------------------------------- navigation model

type ScopeId = "you" | "workspace" | "instance";

type PageDef = {
  /** "scope/page", the value of `settings` in the store. */
  path: string;
  label: string;
  description: string;
  Body: ComponentType;
};

const DEFAULT_PATH = "you/profile";

const PAGES: Record<ScopeId, PageDef[]> = {
  you: [
    {
      path: "you/profile",
      label: "Profile",
      description: "How you appear to the people you work with.",
      Body: ProfilePage,
    },
    {
      path: "you/preferences",
      label: "Preferences",
      description: "How Snowblocks looks and starts for you, in every workspace on this instance.",
      Body: PreferencesPage,
    },
    {
      path: "you/notifications",
      label: "Notifications",
      description: "What reaches your Inbox, and what never does.",
      Body: NotificationsPage,
    },
    {
      path: "you/agents",
      label: "Personal agents",
      description: "Your own agent works in Snowblocks as you, through Snowblocks MCP.",
      Body: AgentsPage,
    },
    {
      path: "you/instances",
      label: "Instances",
      description: "The instances this client is connected to, and the account you use on each.",
      Body: InstancesPage,
    },
    {
      path: "you/shortcuts",
      label: "Keyboard shortcuts",
      description: "The keys that work everywhere in Snowblocks.",
      Body: ShortcutsPage,
    },
  ],
  workspace: [
    {
      path: "workspace/general",
      label: "General",
      description: "The name and face of this workspace.",
      Body: GeneralPage,
    },
    {
      path: "workspace/members",
      label: "Members",
      description: "Who can open this workspace and what they may change.",
      Body: MembersPage,
    },
    {
      path: "workspace/blocks",
      label: "Blocks",
      description: "The blocks in this workspace and how its navigation arranges them.",
      Body: BlocksPage,
    },
    {
      path: "workspace/connections",
      label: "Connections",
      description: "What Snowblocks may read from the external apps in this workspace.",
      Body: ConnectionsPage,
    },
    {
      path: "workspace/plugins",
      label: "Plugins",
      description: "Community packages installed in this workspace.",
      Body: PluginsPage,
    },
    {
      path: "workspace/automations",
      label: "Automations",
      description: "Rules that every automation in this workspace follows.",
      Body: AutomationsPage,
    },
  ],
  instance: [
    {
      path: "instance/overview",
      label: "Overview",
      description: "The installation of Snowblocks this workspace runs on.",
      Body: OverviewPage,
    },
    {
      path: "instance/accounts",
      label: "User accounts",
      description: "Everyone who can sign in to this instance.",
      Body: AccountsPage,
    },
    {
      path: "instance/workspaces",
      label: "Workspaces",
      description: "Every workspace this instance hosts.",
      Body: WorkspacesPage,
    },
    {
      path: "instance/updates",
      label: "Updates and backups",
      description: "How this instance stays current and recoverable.",
      Body: UpdatesPage,
    },
  ],
};

type ScopeView = {
  id: ScopeId;
  /**
   * The name on the scope switch. The server is the backend as a whole; an instance is one
   * deployment of it on some machine, and that is what these settings belong to.
   */
  label: string;
  mark: ReactNode;
  pages: PageDef[];
};

type Nav = {
  scopes: ScopeView[];
  scope: ScopeView;
  page: PageDef;
  deepLinked: boolean;
  selectScope: (id: ScopeId) => void;
};

function useSettingsNav(): Nav {
  const path = useProto((s) => s.settings);
  const { workspace, instance } = useWorkspace();
  const lastByScope = useRef<Partial<Record<ScopeId, string>>>({});

  const nav = useMemo(() => {
    const InstanceIcon = instance.kind === "local" ? Laptop : Server;
    const scopes: ScopeView[] = [
      {
        id: "you",
        label: "You",
        mark: (
          <span
            aria-hidden
            className="grid size-4 shrink-0 place-items-center rounded-full bg-(--wash-press) text-[9px] font-semibold text-foreground"
          >
            {instance.account.initials}
          </span>
        ),
        pages: PAGES.you,
      },
      {
        id: "workspace",
        label: "Workspace",
        mark: <WorkspaceAvatar workspace={workspace} size="xs" />,
        pages: PAGES.workspace,
      },
      {
        id: "instance",
        label: "Snowblocks instance",
        mark: (
          <span
            aria-hidden
            className="grid size-4 shrink-0 place-items-center rounded-sm border border-hair-2 text-icon"
          >
            <InstanceIcon className="size-2.5" />
          </span>
        ),
        pages: PAGES.instance,
      },
    ];
    const first = scopes[0] as ScopeView;
    const scope = scopes.find((entry) => entry.pages.some((page) => page.path === path)) ?? first;
    const page = scope.pages.find((entry) => entry.path === path) ?? (first.pages[0] as PageDef);
    const selectScope = (id: ScopeId) => {
      const target = scopes.find((entry) => entry.id === id);
      if (!target) return;
      const remembered = lastByScope.current[id];
      const next =
        remembered && target.pages.some((candidate) => candidate.path === remembered)
          ? remembered
          : (target.pages[0]?.path ?? DEFAULT_PATH);
      openSettings(next);
    };
    return {
      scopes,
      scope,
      page,
      deepLinked: page.path === path && path !== DEFAULT_PATH,
      selectScope,
    };
  }, [path, workspace, instance]);

  useEffect(() => {
    lastByScope.current[nav.scope.id] = nav.page.path;
  }, [nav.scope.id, nav.page.path]);

  return nav;
}

// ---------------------------------------------------------------- shared pieces

/** The scope switch: horizontal tabs in PageHeader's `below` slot, matching BlockSubnav. */
function ScopeTabs({ nav, onSelect }: { nav: Nav; onSelect: (id: ScopeId) => void }) {
  return (
    <nav
      aria-label="Settings scope"
      className="flex items-center overflow-x-auto px-2 no-scrollbar"
    >
      {nav.scopes.map((scope) => {
        const selected = scope.id === nav.scope.id;
        return (
          <button
            key={scope.id}
            type="button"
            aria-current={selected ? "true" : undefined}
            onClick={() => onSelect(scope.id)}
            className={cn(
              "relative flex h-(--ctl-lg) shrink-0 items-center gap-1.5 px-2.5 text-sm outline-none after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "font-medium text-foreground after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {scope.mark}
            <span>{scope.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** The active scope's pages in the left column. */
function ScopePageNav({ scope, current }: { scope: ScopeView; current: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      {scope.pages.map((page) => {
        const active = page.path === current;
        return (
          <button
            key={page.path}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => openSettings(page.path)}
            className={cn(
              "flex h-(--ctl) w-full items-center rounded-md px-2.5 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-(--wash-on) font-medium text-accent-foreground"
                : "text-muted-foreground hover:bg-(--wash-hover) hover:text-foreground",
            )}
          >
            <span className="truncate">{page.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** The active scope's pages as a horizontal scrollable strip, for narrow panels. */
function NarrowPageStrip({ scope, current }: { scope: ScopeView; current: string }) {
  return (
    <nav
      aria-label={`${scope.label} pages`}
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-3 py-(--space-1-5) no-scrollbar @2xl/frame:hidden"
    >
      {scope.pages.map((page) => {
        const active = page.path === current;
        return (
          <button
            key={page.path}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => openSettings(page.path)}
            className={cn(
              "flex h-(--ctl-sm) shrink-0 items-center rounded-md px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-(--wash-on) font-medium text-accent-foreground"
                : "text-muted-foreground hover:bg-(--wash-hover) hover:text-foreground",
            )}
          >
            {page.label}
          </button>
        );
      })}
    </nav>
  );
}

/** One settings page: its title, one line about it, then its sections. */
function PageView({ page, className }: { page: PageDef; className?: string }) {
  return (
    <article
      className={cn(
        "@container/settings mx-auto flex w-full max-w-[42rem] flex-col gap-(--space-7)",
        className,
      )}
    >
      <header className="flex flex-col gap-1.5">
        <h2 className="type-title text-xl">{page.label}</h2>
        <p className="text-pretty text-muted-foreground">{page.description}</p>
      </header>
      <div className="flex flex-col gap-(--space-5)">
        <page.Body />
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- desktop & tablet view

function ScopesView({ nav }: { nav: Nav }) {
  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
        below={<ScopeTabs nav={nav} onSelect={nav.selectScope} />}
      />
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col @2xl/frame:flex-row">
          <nav
            aria-label={`${nav.scope.label} settings`}
            className="hidden w-52 shrink-0 overflow-y-auto border-r px-2.5 pt-(--space-3) pb-(--space-6) @2xl/frame:block"
          >
            <ScopePageNav scope={nav.scope} current={nav.page.path} />
          </nav>
          <NarrowPageStrip scope={nav.scope} current={nav.page.path} />
          <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PageView page={nav.page} className="px-(--space-6) pt-(--space-7) pb-16" />
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- phone view

/** A scope's list of pages first, then one page with a way back to the list. */
function PhoneView({ nav }: { nav: Nav }) {
  const [view, setView] = useState<"list" | "page">(nav.deepLinked ? "page" : "list");
  const seen = useRef(nav.page.path);
  useEffect(() => {
    if (seen.current === nav.page.path) return;
    seen.current = nav.page.path;
    setView("page");
  }, [nav.page.path]);

  const pick = (path: string) => {
    seen.current = path;
    openSettings(path);
    setView("page");
  };

  const switchScopeInList = (id: ScopeId) => {
    const target = nav.scopes.find((entry) => entry.id === id);
    if (!target) return;
    const next = target.pages[0]?.path ?? DEFAULT_PATH;
    seen.current = next;
    openSettings(next);
    setView("list");
  };

  if (view === "page") {
    return (
      <>
        <PageHeader
          title="Settings"
          icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
          below={
            <div className="flex px-3 pb-(--space-1-5)">
              <button
                type="button"
                onClick={() => setView("list")}
                className="-ml-1.5 flex h-9 items-center gap-0.5 rounded-md pr-2.5 pl-1 text-sm font-medium outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
              >
                <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
                <span className="truncate">{nav.scope.label}</span>
              </button>
            </div>
          }
        />
        <div key={nav.page.path} className="min-h-0 flex-1 overflow-y-auto">
          <PageView page={nav.page} className="px-(--space-4) pt-(--space-3) pb-14" />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
        below={<ScopeTabs nav={nav} onSelect={switchScopeInList} />}
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-(--space-4)">
        <ul className="flex flex-col divide-y border-b">
          {nav.scope.pages.map((page) => (
            <li key={page.path}>
              <button
                type="button"
                onClick={() => pick(page.path)}
                className="flex h-11 w-full items-center justify-between gap-3 text-left text-base outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="truncate">{page.label}</span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- root

export default function Settings() {
  const nav = useSettingsNav();
  const phone = useDevice() === "phone";
  return phone ? <PhoneView nav={nav} /> : <ScopesView nav={nav} />;
}
