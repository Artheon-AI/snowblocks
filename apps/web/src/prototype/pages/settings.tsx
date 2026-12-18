// PROTOTYPE ONLY. Settings in three frames over one navigation model and one set of page bodies.
// - "mode": settings takes over the app, with its own sidebar (Linear).
// - "page": settings is a page inside the shell, so the shell's navigation stays.
// - "dialog": settings opens over the app.
// Three scopes: You (follows the person on this instance), the current workspace, and the
// instance it runs on. Every page says which scope it belongs to.
// Phone form, in all three frames: the navigation list as a full screen, then the chosen page
// as a full screen with a way back. A link straight to a page (for example "Personal agent" in
// the account menu) opens the page; plain "Settings" opens the list.
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Laptop,
  Server,
  Settings as SettingsIcon,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { closeSettings, openSettings, useDevice, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { store, useProto } from "../state";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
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
  /** The scope's name: "You", the workspace's name, the instance's host. */
  label: string;
  /** What kind of thing it is, under the name in navigation. */
  caption: string;
  /** Short form for the badge next to a page title. */
  badge: string;
  mark: ReactNode;
  pages: PageDef[];
};

type Nav = { scopes: ScopeView[]; scope: ScopeView; page: PageDef; deepLinked: boolean };

function useSettingsNav(): Nav {
  const path = useProto((s) => s.settings);
  const { workspace, instance } = useWorkspace();
  return useMemo(() => {
    const InstanceIcon = instance.kind === "local" ? Laptop : Server;
    const scopes: ScopeView[] = [
      {
        id: "you",
        label: "You",
        caption: "Follows you on this instance",
        badge: "Only you",
        mark: (
          <span
            aria-hidden
            className="grid size-5 shrink-0 place-items-center rounded-full bg-foreground/10 text-[9px] font-semibold"
          >
            {instance.account.initials}
          </span>
        ),
        pages: PAGES.you,
      },
      {
        id: "workspace",
        label: workspace.name,
        caption: "This workspace",
        badge: workspace.name,
        mark: <WorkspaceAvatar workspace={workspace} size="sm" />,
        pages: PAGES.workspace,
      },
      {
        id: "instance",
        label: instance.host,
        caption: "Instance, for its admins",
        badge: `${instance.host}, admins only`,
        mark: (
          <span
            aria-hidden
            className="grid size-5 shrink-0 place-items-center rounded-md border text-muted-foreground"
          >
            <InstanceIcon className="size-3" />
          </span>
        ),
        pages: PAGES.instance,
      },
    ];
    const first = scopes[0] as ScopeView;
    const scope = scopes.find((entry) => entry.pages.some((page) => page.path === path)) ?? first;
    const page = scope.pages.find((entry) => entry.path === path) ?? (first.pages[0] as PageDef);
    return { scopes, scope, page, deepLinked: page.path === path && path !== DEFAULT_PATH };
  }, [path, workspace, instance]);
}

// ---------------------------------------------------------------- shared pieces

function ScopeHeading({ scope, className }: { scope: ScopeView; className?: string }) {
  return (
    <div className={cn("flex items-center gap-2", className)}>
      {scope.mark}
      <div className="flex min-w-0 flex-col">
        <span className="truncate text-[13px] leading-tight font-semibold">{scope.label}</span>
        <span className="truncate text-[11px] leading-tight text-muted-foreground">
          {scope.caption}
        </span>
      </div>
    </div>
  );
}

/** The three scopes as labelled groups. "sidebar" sits on bg-sidebar, "quiet" on the page. */
function NavGroups({ nav, tone }: { nav: Nav; tone: "sidebar" | "quiet" }) {
  return (
    <div className="flex flex-col gap-4">
      {nav.scopes.map((scope) => (
        <div key={scope.id} className="flex flex-col gap-px">
          <ScopeHeading scope={scope} className="px-2 pb-1.5" />
          {scope.pages.map((page) => {
            const active = page.path === nav.page.path;
            return (
              <button
                key={page.path}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => openSettings(page.path)}
                className={cn(
                  "flex h-7 items-center rounded-md pr-2 pl-9 text-left text-[13px] outline-none focus-visible:ring-2",
                  tone === "sidebar"
                    ? "focus-visible:ring-sidebar-ring"
                    : "focus-visible:ring-ring",
                  active
                    ? tone === "sidebar"
                      ? "bg-sidebar-accent font-medium text-sidebar-accent-foreground"
                      : "bg-accent font-medium text-accent-foreground"
                    : tone === "sidebar"
                      ? "text-sidebar-foreground/80 hover:bg-sidebar-accent/60 hover:text-sidebar-foreground"
                      : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
                )}
              >
                <span className="truncate">{page.label}</span>
              </button>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/** The same navigation as one select, for a narrow page. */
function NavSelect({ nav }: { nav: Nav }) {
  const items = nav.scopes.flatMap((scope) =>
    scope.pages.map((page) => ({ value: page.path, label: `${scope.label}: ${page.label}` })),
  );
  return (
    <Select
      items={items}
      value={nav.page.path}
      onValueChange={(next) => {
        if (typeof next === "string") openSettings(next);
      }}
    >
      <SelectTrigger aria-label="Settings page" className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false}>
        {nav.scopes.map((scope) => (
          <SelectGroup key={scope.id}>
            <SelectLabel>
              {scope.label}, {scope.caption.toLowerCase()}
            </SelectLabel>
            {scope.pages.map((page) => (
              <SelectItem key={page.path} value={page.path}>
                {page.label}
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}

/** One settings page: its title, the scope it belongs to, one line about it, then the body. */
function PageView({ nav, className }: { nav: Nav; className?: string }) {
  const { page, scope } = nav;
  return (
    <article className={cn("@container/settings flex flex-col gap-9", className)}>
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">{page.label}</h2>
          <Badge variant="outline" className="h-6 gap-1.5 pl-1 font-normal text-muted-foreground">
            <span className="grid scale-[0.8] place-items-center">{scope.mark}</span>
            {scope.badge}
          </Badge>
        </div>
        <p className="text-pretty text-muted-foreground">{page.description}</p>
      </header>
      <page.Body />
    </article>
  );
}

// ---------------------------------------------------------------- frames

export default function Settings({ layout = "page" }: { layout?: "mode" | "page" | "dialog" }) {
  const nav = useSettingsNav();
  const phone = useDevice() === "phone";
  if (phone) return <PhoneFrame layout={layout} nav={nav} />;
  if (layout === "mode") return <ModeFrame nav={nav} />;
  if (layout === "page") return <PageFrame nav={nav} />;
  return <DialogFrame nav={nav} />;
}

/** Esc leaves settings when settings is the whole app, unless something is open on top. */
function useEscToLeave() {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (store.get().overlay !== null) return;
      if (document.querySelector("[role='dialog'], [role='listbox'], [role='menu']")) return;
      closeSettings();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

function ModeFrame({ nav }: { nav: Nav }) {
  const { workspace } = useWorkspace();
  useEscToLeave();
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-60 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
        <div className="p-2">
          <button
            type="button"
            onClick={closeSettings}
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] font-medium outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
          >
            <ArrowLeft className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">Back to {workspace.name}</span>
            <Kbd className="ml-auto">Esc</Kbd>
          </button>
        </div>
        <nav aria-label="Settings" className="min-h-0 flex-1 overflow-y-auto px-2 pt-2 pb-6">
          <NavGroups nav={nav} tone="sidebar" />
        </nav>
      </aside>
      <main key={nav.page.path} className="min-w-0 flex-1 overflow-y-auto bg-background">
        <h1 className="sr-only">Settings</h1>
        <PageView nav={nav} className="mx-auto w-full max-w-[42rem] px-8 pt-12 pb-20" />
      </main>
    </div>
  );
}

function PageFrame({ nav }: { nav: Nav }) {
  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
      >
        <Button variant="ghost" size="sm" onClick={closeSettings}>
          Done
        </Button>
      </PageHeader>
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col @3xl/frame:flex-row">
          <nav
            aria-label="Settings"
            className="hidden w-56 shrink-0 overflow-y-auto border-r px-2 pt-5 pb-6 @3xl/frame:block"
          >
            <NavGroups nav={nav} tone="quiet" />
          </nav>
          <div className="shrink-0 border-b px-4 py-2 @3xl/frame:hidden">
            <NavSelect nav={nav} />
          </div>
          <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PageView nav={nav} className="mx-auto w-full max-w-[42rem] px-6 pt-8 pb-16" />
          </div>
        </div>
      </div>
    </>
  );
}

/** Drawn inside a dialog that already has a close button in its top right corner. */
function DialogFrame({ nav }: { nav: Nav }) {
  return (
    <div className="flex min-h-0 flex-1">
      <aside className="flex w-56 shrink-0 flex-col border-r bg-sidebar text-sidebar-foreground">
        <div className="flex h-12 shrink-0 items-center px-4 text-sm font-semibold">Settings</div>
        <nav aria-label="Settings" className="min-h-0 flex-1 overflow-y-auto px-2 pb-5">
          <NavGroups nav={nav} tone="sidebar" />
        </nav>
      </aside>
      <div key={nav.page.path} className="min-w-0 flex-1 overflow-y-auto">
        <PageView nav={nav} className="mx-auto w-full max-w-[42rem] px-8 pt-11 pb-12" />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- phone

function PhoneList({ nav, onPick }: { nav: Nav; onPick: (path: string) => void }) {
  return (
    <div className="flex flex-col gap-6 px-4 pt-2 pb-10">
      {nav.scopes.map((scope) => (
        <section key={scope.id} className="flex flex-col">
          <ScopeHeading scope={scope} className="pb-2" />
          <ul className="flex flex-col divide-y border-y">
            {scope.pages.map((page) => (
              <li key={page.path}>
                <button
                  type="button"
                  onClick={() => onPick(page.path)}
                  className="flex h-11 w-full items-center justify-between gap-3 text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">{page.label}</span>
                  <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function BackRow({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-ml-1.5 flex h-9 items-center gap-0.5 rounded-md pr-2.5 pl-1 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring"
    >
      <ChevronLeft className="size-4 shrink-0 text-muted-foreground" />
      <span className="truncate">{label}</span>
    </button>
  );
}

function PhoneFrame({ layout, nav }: { layout: "mode" | "page" | "dialog"; nav: Nav }) {
  const { workspace } = useWorkspace();
  const [view, setView] = useState<"list" | "page">(nav.deepLinked ? "page" : "list");
  // A link to another settings page that arrives while settings is open shows that page.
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
  const body =
    view === "list" ? (
      <PhoneList nav={nav} onPick={pick} />
    ) : (
      <PageView nav={nav} className="px-4 pt-3 pb-14" />
    );
  const toList = <BackRow label="All settings" onClick={() => setView("list")} />;
  const scroller = (
    <div key={`${view}:${nav.page.path}`} className="min-h-0 flex-1 overflow-y-auto">
      {body}
    </div>
  );

  if (layout === "page") {
    return (
      <>
        <PageHeader
          title="Settings"
          icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
          below={view === "page" ? <div className="flex px-3 pb-1.5">{toList}</div> : undefined}
        >
          <Button variant="ghost" size="sm" onClick={closeSettings}>
            Done
          </Button>
        </PageHeader>
        {view === "list" && <div className="h-3 shrink-0" />}
        {scroller}
      </>
    );
  }

  if (layout === "dialog") {
    // The dialog's own close button sits in the top right corner of this row.
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center px-4 pr-12">
          {view === "list" ? <span className="text-base font-semibold">Settings</span> : toList}
        </div>
        {scroller}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <div className="flex h-12 shrink-0 items-center px-4">
        {view === "list" ? (
          <BackRow label={`Back to ${workspace.name}`} onClick={closeSettings} />
        ) : (
          toList
        )}
      </div>
      {view === "list" && (
        <h1 className="px-4 pt-1 pb-3 text-2xl font-semibold tracking-tight">Settings</h1>
      )}
      {scroller}
    </div>
  );
}
