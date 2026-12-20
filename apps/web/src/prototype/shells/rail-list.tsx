// PROTOTYPE ONLY. The page list beside the rail: where Discord keeps a server's channels.
// A block gets a header with its own menu, its pages (optionally in categories, with saved views
// hanging under the open page the way threads hang under a channel), then pins and unfinished
// work. Home gets the same column with different contents, as Discord does for direct messages.
import {
  Bell,
  ChevronDown,
  CornerDownRight,
  Flag,
  Home,
  Inbox,
  Pin,
  Plus,
  Search,
} from "lucide-react";
import {
  useState,
  type CSSProperties,
  type MouseEvent,
  type ReactElement,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import type { Block, ResumeItem } from "../data";
import {
  go,
  handOff,
  openBlock,
  openOverlay,
  openSettings,
  parseAt,
  tabsMode,
  useBlocks,
  useInbox,
  usePinned,
  usePlace,
  useResume,
  useSettingsForm,
  useWorkspace,
} from "../nav";
import { START_NAME, useStart, useSteps } from "../pages/start-model";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { PageIcon } from "../shared/page-icon";
import { StartCard } from "../shared/start";
import { WorkspaceMenu } from "../shared/workspace-menu";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { createsOf, pageGroups, viewsOf } from "./rail-model";

// ---------------------------------------------------------------- rows

const ROW =
  "group/line flex h-8 w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-[13px] text-sidebar-foreground/75 outline-none hover:bg-foreground/[0.05] hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring [&>svg]:size-4 [&>svg]:shrink-0";
const ROW_ACTIVE =
  "bg-foreground/[0.08] font-medium text-sidebar-foreground hover:bg-foreground/[0.08]";
const COUNT = "ml-auto shrink-0 text-xs font-normal text-muted-foreground tabular-nums";

/** ⌘-click opens the place in a new tab, as it does in Discord. */
function visit(at: string, peek?: string | null) {
  return (event: MouseEvent) =>
    go(at, { newTab: event.metaKey || event.ctrlKey, peek: peek ?? null });
}

function Line({
  icon,
  label,
  end,
  active = false,
  onClick,
}: {
  icon?: ReactNode;
  label: string;
  end?: ReactNode;
  active?: boolean;
  onClick: (event: MouseEvent) => void;
}) {
  return (
    <button
      type="button"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
      className={cn(ROW, active && ROW_ACTIVE)}
    >
      {icon}
      <span className="truncate">{label}</span>
      {end}
    </button>
  );
}

/** A row with a second, quieter line. */
function TallLine({
  icon,
  title,
  detail,
  onClick,
}: {
  icon?: ReactNode;
  title: string;
  detail: string;
  onClick: (event: MouseEvent) => void;
}) {
  return (
    <button type="button" onClick={onClick} className={cn(ROW, "h-auto items-start py-1.5")}>
      {icon && <span className="flex h-5 shrink-0 items-center">{icon}</span>}
      <span className="flex min-w-0 flex-col">
        <span className="truncate text-sidebar-foreground">{title}</span>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </span>
    </button>
  );
}

/** A heading that folds its rows away. A folded category still shows the row you are on. */
function Category({
  id,
  name,
  children,
  current,
}: {
  /** Stable key for remembering that it is folded. */
  id: string;
  name: string;
  children: ReactNode;
  /** Drawn in place of the rows while folded. */
  current?: ReactNode;
}) {
  const folded = useProto((s) => s.collapsed.includes(id));
  const toggle = () =>
    store.set((s) => ({
      collapsed: folded ? s.collapsed.filter((entry) => entry !== id) : [...s.collapsed, id],
    }));
  return (
    <section className="flex flex-col">
      <button
        type="button"
        aria-expanded={!folded}
        onClick={toggle}
        className="flex h-7 items-center gap-1 rounded-md px-2 text-left text-xs font-medium text-muted-foreground outline-none hover:text-sidebar-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <span className="truncate">{name}</span>
        <ChevronDown
          className={cn(
            "size-3 shrink-0 transition-transform duration-150",
            folded && "-rotate-90",
          )}
        />
      </button>
      {folded ? current : children}
    </section>
  );
}

function Note({ children }: { children: ReactNode }) {
  return <p className="px-2 text-xs leading-relaxed text-muted-foreground">{children}</p>;
}

export function AddFirstBlock({ className }: { className?: string }) {
  return (
    <button
      type="button"
      onClick={() => openOverlay("catalogue")}
      className={cn(
        "flex w-full flex-col gap-1 rounded-lg border border-dashed p-3 text-left text-[13px] outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-sidebar-ring",
        className,
      )}
    >
      <span className="flex items-center gap-2 font-medium">
        <Plus className="size-4" />
        Add your first block
      </span>
      <span className="text-xs text-muted-foreground">
        A block is an app in this workspace: one of ours, or a tool you already use.
      </span>
    </button>
  );
}

// ---------------------------------------------------------------- frame

function Frame({
  header,
  children,
  clear,
  fade,
  foot,
  search = true,
}: {
  header: ReactNode;
  children: ReactNode;
  clear: number;
  fade: boolean;
  foot?: ReactNode;
  /** False when the header already is the search button. */
  search?: boolean;
}) {
  const searchHere = useTweak("search-at") === "list" && search;
  return (
    <div className="flex h-full min-h-0 w-full flex-col text-sidebar-foreground">
      {header}
      {searchHere && <ListSearch />}
      <div
        className={cn(
          "hover-scrollbar flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-2 pt-2",
          fade &&
            "[mask-image:linear-gradient(to_bottom,black_calc(100%-var(--clear)-1rem),transparent_calc(100%-var(--clear)))]",
        )}
        style={{ paddingBottom: clear + 12, "--clear": `${String(clear)}px` } as CSSProperties}
      >
        {children}
      </div>
      {foot}
    </div>
  );
}

/** Discord's "Find or start a conversation": a field at the top of the column. */
function ListSearch() {
  const place = usePlace();
  const blocks = useBlocks();
  const block = place.kind === "block" ? blocks.find((entry) => entry.id === place.block) : null;
  return (
    <div className="shrink-0 px-2 pt-2">
      <button
        type="button"
        onClick={() => openOverlay("palette")}
        className="flex h-8 w-full items-center gap-2 rounded-md bg-foreground/[0.06] px-2 text-[13px] text-muted-foreground outline-none hover:bg-foreground/[0.09] hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <Search className="size-3.5 shrink-0" />
        <span className="truncate">{block ? `Search ${block.name}` : "Find or jump to"}</span>
        <Kbd className="ml-auto">⌘K</Kbd>
      </button>
    </div>
  );
}

const HEADER =
  "flex h-12 min-w-0 flex-1 items-center gap-2 px-4 text-left text-[15px] font-semibold outline-none hover:bg-foreground/[0.04] focus-visible:ring-2 focus-visible:ring-sidebar-ring focus-visible:ring-inset aria-expanded:bg-foreground/[0.06]";

/** The name of what the column lists, as a button that opens its menu (Discord's server header). */
function Header({
  icon,
  title,
  menu,
  end,
}: {
  icon?: ReactNode;
  title: string;
  /** Wraps the title button in a menu. Without it the title is plain text. */
  menu?: (trigger: ReactElement) => ReactNode;
  end?: ReactNode;
}) {
  const inner = (
    <>
      {icon}
      <span className="truncate">{title}</span>
    </>
  );
  return (
    <div className="flex h-12 shrink-0 items-center border-b border-foreground/[0.07]">
      {menu ? (
        menu(
          <button type="button" className={HEADER}>
            {inner}
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </button>,
        )
      ) : (
        <div className={cn(HEADER, "hover:bg-transparent")}>{inner}</div>
      )}
      {end && <div className="flex shrink-0 items-center pr-2.5 pl-1">{end}</div>}
    </div>
  );
}

/**
 * Discord's Home has no name to show, so "Find or start a conversation" takes the header's place
 * and opens the Quick Switcher. Home gets the same button when the workspace name lives elsewhere.
 */
function SearchHeader() {
  return (
    <div className="flex h-12 shrink-0 items-center border-b border-foreground/[0.07] px-2.5">
      <button
        type="button"
        onClick={() => openOverlay("palette")}
        className="flex h-8 w-full items-center gap-2 rounded-lg border border-foreground/[0.07] bg-foreground/[0.05] px-2.5 text-[13px] text-muted-foreground outline-none hover:bg-foreground/[0.08] hover:text-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <Search className="size-3.5 shrink-0" />
        <span className="truncate">Find or jump to</span>
        <Kbd className="ml-auto">⌘K</Kbd>
      </button>
    </div>
  );
}

// ---------------------------------------------------------------- one block

function BlockMenu({ block, trigger }: { block: Block; trigger: ReactElement }) {
  const { workspace } = useWorkspace();
  const tabs = useProto((s) => tabsMode(s) === "workspace");
  const external = block.kind === "external";
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent className="min-w-56" sideOffset={4} alignOffset={8}>
        {block.author && (
          <>
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-normal">{block.author}</DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}
        <DropdownMenuGroup>
          {external ? (
            <DropdownMenuItem onClick={() => handOff(block)}>
              Open {block.name}
              <OpensOutside className="ml-auto" />
            </DropdownMenuItem>
          ) : (
            tabs && (
              <DropdownMenuItem onClick={() => openBlock(block, { newTab: true })}>
                Open in a new tab
              </DropdownMenuItem>
            )
          )}
          <DropdownMenuItem onClick={() => openSettings("you/notifications")}>
            Notifications
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("workspace/members")}>
            Who can use {block.name}
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => openSettings(external ? "workspace/connections" : "workspace/blocks")}
          >
            {external ? "Connection" : "Block settings"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem variant="destructive" onClick={() => openSettings("workspace/blocks")}>
            Remove from {workspace.name}
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "New" in the block's header. A chat app has no such button; every GTM tool we mapped does. */
function NewMenu({ block }: { block: Block }) {
  const creates = createsOf(block.id);
  if (creates.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={`New in ${block.name}`}>
            <Plus />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="min-w-44">
        <DropdownMenuGroup>
          <DropdownMenuLabel>New in {block.name}</DropdownMenuLabel>
          {creates.map((thing) => (
            <DropdownMenuItem
              key={thing}
              onClick={() =>
                toast(`New ${thing.toLowerCase()}`, {
                  description: "The prototype stops here. The form belongs to the block.",
                  id: "new",
                })
              }
            >
              {thing}
            </DropdownMenuItem>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function resumeBlock(item: ResumeItem): string {
  const place = parseAt(item.at);
  return place.kind === "block" ? place.block : "";
}

function BlockList({ block, clear, fade, foot }: ListProps & { block: Block }) {
  const place = usePlace();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const categories = useTweak("page-groups") === "categories";
  const showViews = useTweak("page-views") !== "none";
  const pins = usePinned().filter((pin) => pin.block === block.id);
  const resume = useResume().filter((item) => resumeBlock(item) === block.id);
  const needsYou = useInbox().needsYou.filter((item) => item.block === block.id);
  const [view, setView] = useState<string | null>(null);
  const here = place.kind === "block" && place.block === block.id;
  const current = here ? (place.section ?? block.sections[0]?.id) : undefined;
  const external = block.external;
  const groups = pageGroups(block, categories);

  const page = (section: Block["sections"][number]) => {
    const active = current === section.id;
    const views = showViews && active ? viewsOf(block.id, section.id) : [];
    return (
      <div key={section.id} className="flex flex-col">
        <Line
          icon={<PageIcon id={section.id} />}
          label={section.name}
          active={active && view === null}
          onClick={(event) => {
            setView(null);
            visit(`b/${block.id}/${section.id}`)(event);
          }}
          end={
            section.count !== undefined ? <span className={COUNT}>{section.count}</span> : undefined
          }
        />
        {views.length > 0 && (
          <div className="relative ml-4 flex flex-col border-l border-foreground/15 pl-2">
            {views.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={view === name}
                onClick={() => setView(view === name ? null : name)}
                className={cn(ROW, "h-7", view === name && ROW_ACTIVE)}
              >
                <span className="truncate">{name}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Frame
      clear={clear}
      fade={fade}
      foot={foot}
      header={
        <Header
          title={block.name}
          menu={(trigger) => <BlockMenu block={block} trigger={trigger} />}
          end={external ? undefined : <NewMenu block={block} />}
        />
      }
    >
      {needsYou.length > 0 && (
        <div className="flex flex-col">
          <Line
            icon={<Bell />}
            label={`${String(needsYou.length)} ${needsYou.length === 1 ? "needs" : "need"} you`}
            onClick={visit(`inbox/${needsYou[0]?.id ?? ""}`)}
            end={<span className="ml-auto size-1.5 shrink-0 rounded-full bg-warning" />}
          />
        </div>
      )}
      {block.sections.length > 0 && (
        <nav aria-label={`${block.name} pages`} className="flex flex-col gap-3">
          {groups.map((group) =>
            group.name === null ? (
              <div key="all" className="flex flex-col">
                {group.pages.map(page)}
              </div>
            ) : (
              <Category
                key={group.name}
                id={`${block.id}/${group.name}`}
                name={group.name}
                current={group.pages.filter((section) => section.id === current).map(page)}
              >
                {group.pages.map(page)}
              </Category>
            ),
          )}
        </nav>
      )}
      {external && (
        <div className="flex flex-col gap-3 px-2">
          <dl className="flex flex-col gap-2 text-xs">
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Opens</dt>
              <dd className="truncate">{external.host}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Signed in as</dt>
              <dd className="truncate">{external.account}</dd>
            </div>
            <div className="flex flex-col">
              <dt className="text-muted-foreground">Connection</dt>
              <dd>
                {external.status === "connected"
                  ? "Connected"
                  : external.status === "expired"
                    ? "Expired"
                    : "Not connected"}
              </dd>
            </div>
          </dl>
          <Button
            variant="outline"
            size="sm"
            className="justify-start"
            onClick={() => handOff(block)}
          >
            Open {block.name}
            <OpensOutside className="ml-auto" />
          </Button>
        </div>
      )}
      {pins.length > 0 && (
        <Category id={`${block.id}/pinned`} name="Pinned">
          {pins.map((pin) => (
            <Line
              key={pin.label}
              icon={<Pin className="text-muted-foreground" />}
              label={pin.label}
              active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
              onClick={visit(pin.at, pin.peek)}
            />
          ))}
        </Category>
      )}
      {resume.length > 0 && (
        <Category id={`${block.id}/resume`} name="Pick up where you left off">
          {resume.map((item) => (
            <TallLine
              key={item.title}
              icon={<CornerDownRight className="text-muted-foreground" />}
              title={item.title}
              detail={item.note}
              onClick={visit(item.at, item.peek)}
            />
          ))}
        </Category>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- home

function StartLine() {
  const start = useStart();
  const { resolved, total } = useSteps();
  const onboarding = useTweak("onboarding");
  const place = usePlace();
  if (!start.showing) return null;
  if (onboarding !== "page" && !(onboarding === "steps" && start.guide === null)) return null;
  return (
    <Line
      icon={<Flag />}
      label={START_NAME}
      active={place.kind === "start"}
      onClick={visit("start")}
      end={
        <span className={COUNT}>
          {resolved}/{total}
        </span>
      }
    />
  );
}

function HomeList({ clear, fade, foot }: ListProps) {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const resume = useResume();
  const pins = usePinned();
  const place = usePlace();
  const at = useProto((s) => s.at);
  const peek = useProto((s) => s.peek);
  const { unread, needsYou } = useInbox();
  const switcherHere = useTweak("ws-menu") === "header";
  const inboxHere = useTweak("inbox-at") === "home";
  const waiting = needsYou.length > 0 ? needsYou.length : unread;

  return (
    <Frame
      clear={clear}
      fade={fade}
      foot={foot}
      search={switcherHere}
      header={
        switcherHere ? (
          <Header
            icon={<WorkspaceAvatar workspace={workspace} size="sm" />}
            title={workspace.name}
            menu={(trigger) => <WorkspaceMenu trigger={trigger} alignOffset={8} />}
          />
        ) : (
          <SearchHeader />
        )
      }
    >
      <nav aria-label="Home" className="flex flex-col">
        <StartLine />
        <Line icon={<Home />} label="Home" active={place.kind === "home"} onClick={visit("home")} />
        {inboxHere && (
          <Line
            icon={<Inbox />}
            label="Inbox"
            active={place.kind === "inbox"}
            onClick={visit("inbox")}
            end={
              waiting > 0 ? (
                <span className="ml-auto grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
                  {waiting}
                </span>
              ) : undefined
            }
          />
        )}
      </nav>
      {blocks.length === 0 && <AddFirstBlock />}
      {resume.length > 0 && (
        <Category id="home/resume" name="Pick up where you left off">
          {resume.map((item) => {
            const block = blocks.find((entry) => entry.id === resumeBlock(item));
            return (
              <TallLine
                key={item.title}
                icon={block ? <BlockIcon block={block} /> : undefined}
                title={item.title}
                detail={item.note}
                onClick={visit(item.at, item.peek)}
              />
            );
          })}
        </Category>
      )}
      {pins.length > 0 && (
        <Category id="home/pinned" name="Pinned">
          {pins.map((pin) => {
            const block = blocks.find((entry) => entry.id === pin.block);
            return (
              <Line
                key={pin.label}
                icon={block ? <BlockIcon block={block} /> : <Pin />}
                label={pin.label}
                active={at === pin.at && pin.peek !== undefined && pin.peek === peek}
                onClick={visit(pin.at, pin.peek)}
              />
            );
          })}
        </Category>
      )}
      {blocks.length > 0 && resume.length === 0 && pins.length === 0 && (
        <Note>
          Nothing is waiting. Work you leave half done and the things you pin show up here.
        </Note>
      )}
      <div className="mt-auto empty:hidden">
        <StartCard collapsible={false} />
      </div>
    </Frame>
  );
}

// ---------------------------------------------------------------- the column

type ListProps = {
  /** Room to leave under the last row so it can scroll clear of a floating panel. */
  clear: number;
  fade: boolean;
  /** Drawn under the list, fixed. */
  foot?: ReactNode;
};

export function PageList(props: ListProps) {
  const place = usePlace();
  const blocks = useBlocks();
  const settings = useSettingsForm();
  const block =
    place.kind === "block" && settings !== "page"
      ? blocks.find((entry) => entry.id === place.block)
      : undefined;
  return block ? <BlockList key={block.id} block={block} {...props} /> : <HomeList {...props} />;
}
