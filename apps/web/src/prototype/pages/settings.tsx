// PROTOTYPE ONLY. Settings always lives inside the shell (no separate modal or mode, no Done
// button). One navigation model and one set of page bodies, shaped by two live tweaks:
// - "settings-nav": how You, this workspace and the instance share settings
//   ("grouped" | "scopes" | "index" | "split").
// - "settings-form": how each page arranges its fields ("rows" | "cards" | "split"), handled in
//   settings-parts.tsx.
import { ChevronLeft, ChevronRight, Laptop, Server, Settings as SettingsIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ComponentType, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { openSettings, useDevice, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Separator } from "../ui/separator";
import { AccountsPage, OverviewPage, UpdatesPage, WorkspacesPage } from "./settings-instance";
import { Sections, useFormWidth } from "./settings-parts";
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
type SettingsNavMode = "grouped" | "scopes" | "index" | "split";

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
  /** Short name used in tabs and group headers: "You", the workspace's name, the instance's host. */
  label: string;
  /** Standalone heading when this scope is its own entry ("Separate entries"). */
  entryTitle: string;
  /** One quiet line explaining the scope. */
  caption: string;
  /** Concise scope label for the inline badge on a page. */
  badge: string;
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

function useSettingsNavMode(): SettingsNavMode {
  const value = useTweak("settings-nav");
  return value === "scopes" || value === "index" || value === "split" ? value : "grouped";
}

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
        entryTitle: "Your settings",
        caption: "Follows you on this instance",
        badge: "Only you",
        mark: (
          <span
            aria-hidden
            className="grid size-4 shrink-0 place-items-center rounded-full bg-foreground/10 text-[9px] font-semibold text-foreground"
          >
            {instance.account.initials}
          </span>
        ),
        pages: PAGES.you,
      },
      {
        id: "workspace",
        label: workspace.name,
        entryTitle: `${workspace.name} settings`,
        caption: "This workspace",
        badge: workspace.name,
        mark: <WorkspaceAvatar workspace={workspace} size="xs" />,
        pages: PAGES.workspace,
      },
      {
        id: "instance",
        label: instance.host,
        entryTitle: `${instance.host} settings`,
        caption: "Instance, for admins",
        badge: `${instance.host}, admins`,
        mark: (
          <span
            aria-hidden
            className="grid size-4 shrink-0 place-items-center rounded border text-muted-foreground"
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

function NavItem({
  label,
  active,
  onClick,
  indented = false,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  indented?: boolean;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(
        "flex h-8 w-full items-center rounded-md pr-2.5 text-left text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
        indented ? "pl-8" : "pl-2.5",
        active
          ? "bg-accent font-medium text-accent-foreground"
          : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
      )}
    >
      <span className="truncate">{label}</span>
    </button>
  );
}

/** Quiet single-line scope label for grouped lists. */
function ScopeLabel({
  scope,
  withCaption = false,
  className,
}: {
  scope: ScopeView;
  withCaption?: boolean;
  className?: string;
}) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2", className)}>
      {scope.mark}
      <span className="truncate text-xs font-medium text-foreground">{scope.label}</span>
      {withCaption && (
        <span className="hidden truncate text-xs text-muted-foreground @lg/frame:inline">
          {scope.caption}
        </span>
      )}
    </div>
  );
}

/** All three scopes as quiet labelled groups in the left column. */
function GroupedNav({ nav }: { nav: Nav }) {
  return (
    <div className="flex flex-col gap-5">
      {nav.scopes.map((scope) => (
        <div key={scope.id} className="flex flex-col gap-0.5">
          <ScopeLabel scope={scope} className="px-2 pb-1" />
          {scope.pages.map((page) => (
            <NavItem
              key={page.path}
              label={page.label}
              active={page.path === nav.page.path}
              indented
              onClick={() => openSettings(page.path)}
            />
          ))}
        </div>
      ))}
    </div>
  );
}

/** Only the active scope's pages in the left column. */
function ScopePageNav({ scope, current }: { scope: ScopeView; current: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="px-2.5 pb-2 text-xs text-muted-foreground">{scope.caption}</p>
      {scope.pages.map((page) => (
        <NavItem
          key={page.path}
          label={page.label}
          active={page.path === current}
          onClick={() => openSettings(page.path)}
        />
      ))}
    </div>
  );
}

/** Horizontal scope tabs in PageHeader's `below` slot, matching BlockSubnav. */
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
              "relative flex h-9 shrink-0 items-center gap-1.5 px-2.5 text-[13px] outline-none after:absolute after:inset-x-2.5 after:bottom-0 after:h-0.5 after:rounded-full focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "font-medium text-foreground after:bg-foreground"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {scope.mark}
            <span className="max-w-44 truncate">{scope.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

/** Horizontal scrollable page strip for narrow panels when a single scope is active. */
function NarrowPageStrip({ scope, current }: { scope: ScopeView; current: string }) {
  return (
    <nav
      aria-label={`${scope.label} pages`}
      className="flex shrink-0 items-center gap-1 overflow-x-auto border-b px-3 py-1.5 no-scrollbar @2xl/frame:hidden"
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
              "flex h-7 shrink-0 items-center rounded-md px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring",
              active
                ? "bg-accent font-medium text-accent-foreground"
                : "text-muted-foreground hover:bg-accent/60 hover:text-foreground",
            )}
          >
            {page.label}
          </button>
        );
      })}
    </nav>
  );
}

/** Grouped select across all scopes, for narrow panels in "grouped" mode. */
function AllPagesSelect({ nav }: { nav: Nav }) {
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
            <SelectLabel>{scope.label}</SelectLabel>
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

/** Page select for one scope, paired with a compact scope switcher in narrow "split" panels. */
function SplitNarrowBar({ nav }: { nav: Nav }) {
  const pageItems = nav.scope.pages.map((page) => ({ value: page.path, label: page.label }));
  const scopeItems = nav.scopes.map((scope) => ({ value: scope.id, label: scope.entryTitle }));
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b px-4 py-2 @2xl/frame:hidden">
      <Select
        items={pageItems}
        value={nav.page.path}
        onValueChange={(next) => {
          if (typeof next === "string") openSettings(next);
        }}
      >
        <SelectTrigger aria-label={`${nav.scope.entryTitle} page`} className="min-w-40 flex-1">
          <SelectValue />
        </SelectTrigger>
        <SelectContent alignItemWithTrigger={false}>
          <SelectGroup>
            {nav.scope.pages.map((page) => (
              <SelectItem key={page.path} value={page.path}>
                {page.label}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
      <Select
        items={scopeItems}
        value={nav.scope.id}
        onValueChange={(next) => {
          if (next === "you" || next === "workspace" || next === "instance") {
            nav.selectScope(next);
          }
        }}
      >
        <SelectTrigger aria-label="Switch settings area" className="w-auto max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="end" alignItemWithTrigger={false}>
          <SelectGroup>
            <SelectLabel>Settings areas</SelectLabel>
            {nav.scopes.map((scope) => (
              <SelectItem key={scope.id} value={scope.id}>
                {scope.entryTitle}
              </SelectItem>
            ))}
          </SelectGroup>
        </SelectContent>
      </Select>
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

/** One settings page: its title, optional quiet scope badge, one line about it, then the body. */
function PageView({
  nav,
  showScope = false,
  className,
}: {
  nav: Nav;
  showScope?: boolean;
  className?: string;
}) {
  const { page, scope } = nav;
  const maxWidth = useFormWidth();
  return (
    <article
      className={cn("@container/settings mx-auto flex w-full flex-col gap-7", maxWidth, className)}
    >
      <header className="flex flex-col gap-1.5">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
          <h2 className="text-xl font-semibold tracking-tight">{page.label}</h2>
          {showScope && (
            <Badge
              variant="secondary"
              className="h-5 gap-1.5 px-2 font-normal text-muted-foreground"
            >
              {scope.mark}
              <span>{scope.badge}</span>
            </Badge>
          )}
        </div>
        <p className="text-pretty text-muted-foreground">{page.description}</p>
      </header>
      <Sections>
        <page.Body />
      </Sections>
    </article>
  );
}

// ---------------------------------------------------------------- desktop & tablet views

function GroupedView({ nav }: { nav: Nav }) {
  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
      />
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col @2xl/frame:flex-row">
          <nav
            aria-label="Settings"
            className="hidden w-56 shrink-0 overflow-y-auto border-r px-2.5 pt-4 pb-6 @2xl/frame:block"
          >
            <GroupedNav nav={nav} />
          </nav>
          <div className="shrink-0 border-b px-4 py-2 @2xl/frame:hidden">
            <AllPagesSelect nav={nav} />
          </div>
          <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PageView nav={nav} showScope className="px-6 pt-7 pb-16" />
          </div>
        </div>
      </div>
    </>
  );
}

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
            className="hidden w-52 shrink-0 overflow-y-auto border-r px-2.5 pt-4 pb-6 @2xl/frame:block"
          >
            <ScopePageNav scope={nav.scope} current={nav.page.path} />
          </nav>
          <NarrowPageStrip scope={nav.scope} current={nav.page.path} />
          <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PageView nav={nav} className="px-6 pt-7 pb-16" />
          </div>
        </div>
      </div>
    </>
  );
}

function IndexView({ nav, phone }: { nav: Nav; phone: boolean }) {
  const [view, setView] = useState<"index" | "page">(nav.deepLinked ? "page" : "index");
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

  if (view === "page") {
    return (
      <>
        <PageHeader
          title={nav.page.label}
          crumbs={phone ? [nav.scope.label] : ["Settings", nav.scope.label]}
          icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
          below={
            <div className="flex px-3 pb-1.5">
              <BackRow label="All settings" onClick={() => setView("index")} />
            </div>
          }
        />
        <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
          <PageView nav={nav} className={phone ? "px-4 pt-4 pb-14" : "px-6 pt-7 pb-16"} />
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
      />
      <div className="@container/frame min-h-0 flex-1 overflow-y-auto">
        <div
          className={cn(
            "mx-auto flex w-full max-w-[56rem] flex-col gap-8",
            phone ? "px-4 pt-5 pb-14" : "px-6 pt-7 pb-16",
          )}
        >
          {nav.scopes.map((scope) => (
            <section key={scope.id} className="flex flex-col gap-3">
              <ScopeLabel scope={scope} withCaption />
              <div className="grid grid-cols-1 gap-2.5 @lg/frame:grid-cols-2 @3xl/frame:grid-cols-3">
                {scope.pages.map((page) => (
                  <button
                    key={page.path}
                    type="button"
                    onClick={() => pick(page.path)}
                    className="group flex flex-col gap-1 rounded-xl bg-card p-3.5 text-left ring-1 ring-foreground/10 outline-none transition-colors hover:bg-accent/40 hover:ring-foreground/20 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-card-foreground">
                        {page.label}
                      </span>
                      <ChevronRight className="size-4 shrink-0 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
                    </span>
                    <span className="line-clamp-2 text-[13px] leading-snug text-pretty text-muted-foreground">
                      {page.description}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

function SplitView({ nav }: { nav: Nav }) {
  const others = nav.scopes.filter((scope) => scope.id !== nav.scope.id);
  return (
    <>
      <PageHeader title={nav.scope.entryTitle} icon={nav.scope.mark} />
      <div className="@container/frame flex min-h-0 flex-1 flex-col">
        <div className="flex min-h-0 flex-1 flex-col @2xl/frame:flex-row">
          <nav
            aria-label={nav.scope.entryTitle}
            className="hidden w-56 shrink-0 flex-col overflow-y-auto border-r px-2.5 pt-4 pb-6 @2xl/frame:flex"
          >
            <ScopePageNav scope={nav.scope} current={nav.page.path} />
            <div className="mt-auto flex flex-col gap-1 pt-6">
              <Separator className="mb-2" />
              <span className="px-2.5 pb-1 text-xs text-muted-foreground">Other settings</span>
              {others.map((scope) => (
                <button
                  key={scope.id}
                  type="button"
                  onClick={() => nav.selectScope(scope.id)}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-left text-[13px] text-muted-foreground outline-none hover:bg-accent/60 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {scope.mark}
                  <span className="truncate">{scope.entryTitle}</span>
                </button>
              ))}
            </div>
          </nav>
          <SplitNarrowBar nav={nav} />
          <div key={nav.page.path} className="min-h-0 min-w-0 flex-1 overflow-y-auto">
            <PageView nav={nav} className="px-6 pt-7 pb-16" />
          </div>
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- phone views

function PhonePageRows({ pages, onPick }: { pages: PageDef[]; onPick: (path: string) => void }) {
  return (
    <ul className="flex flex-col divide-y border-y">
      {pages.map((page) => (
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
  );
}

function PhoneView({ nav, mode }: { nav: Nav; mode: Exclude<SettingsNavMode, "index"> }) {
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
    const backLabel =
      mode === "grouped"
        ? "All settings"
        : mode === "scopes"
          ? nav.scope.label
          : nav.scope.entryTitle;
    return (
      <>
        <PageHeader
          title={mode === "split" ? nav.page.label : "Settings"}
          icon={
            mode === "split" ? (
              nav.scope.mark
            ) : (
              <SettingsIcon className="size-4 shrink-0 text-muted-foreground" />
            )
          }
          below={
            <div className="flex px-3 pb-1.5">
              <BackRow label={backLabel} onClick={() => setView("list")} />
            </div>
          }
        />
        <div key={nav.page.path} className="min-h-0 flex-1 overflow-y-auto">
          <PageView nav={nav} showScope={mode === "grouped"} className="px-4 pt-3 pb-14" />
        </div>
      </>
    );
  }

  if (mode === "scopes") {
    return (
      <>
        <PageHeader
          title="Settings"
          icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
          below={<ScopeTabs nav={nav} onSelect={switchScopeInList} />}
        />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-3 px-4 pt-4 pb-10">
            <p className="text-xs text-muted-foreground">{nav.scope.caption}</p>
            <PhonePageRows pages={nav.scope.pages} onPick={pick} />
          </div>
        </div>
      </>
    );
  }

  if (mode === "split") {
    const others = nav.scopes.filter((scope) => scope.id !== nav.scope.id);
    return (
      <>
        <PageHeader title={nav.scope.entryTitle} icon={nav.scope.mark} />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="flex flex-col gap-6 px-4 pt-4 pb-10">
            <div className="flex flex-col gap-2">
              <p className="text-xs text-muted-foreground">{nav.scope.caption}</p>
              <PhonePageRows pages={nav.scope.pages} onPick={pick} />
            </div>
            <section className="flex flex-col gap-2">
              <span className="text-xs font-medium text-muted-foreground">Other settings</span>
              <ul className="flex flex-col divide-y border-y">
                {others.map((scope) => (
                  <li key={scope.id}>
                    <button
                      type="button"
                      onClick={() => switchScopeInList(scope.id)}
                      className="flex h-11 w-full items-center gap-2.5 text-left text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {scope.mark}
                      <span className="truncate">{scope.entryTitle}</span>
                      <ChevronRight className="ml-auto size-4 shrink-0 text-muted-foreground" />
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Settings"
        icon={<SettingsIcon className="size-4 shrink-0 text-muted-foreground" />}
      />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-6 px-4 pt-5 pb-10">
          {nav.scopes.map((scope) => (
            <section key={scope.id} className="flex flex-col gap-2">
              <ScopeLabel scope={scope} />
              <PhonePageRows pages={scope.pages} onPick={pick} />
            </section>
          ))}
        </div>
      </div>
    </>
  );
}

// ---------------------------------------------------------------- root

export default function Settings() {
  const nav = useSettingsNav();
  const mode = useSettingsNavMode();
  const phone = useDevice() === "phone";

  if (mode === "index") return <IndexView nav={nav} phone={phone} />;
  if (phone) return <PhoneView nav={nav} mode={mode} />;
  if (mode === "scopes") return <ScopesView nav={nav} />;
  if (mode === "split") return <SplitView nav={nav} />;
  return <GroupedView nav={nav} />;
}
