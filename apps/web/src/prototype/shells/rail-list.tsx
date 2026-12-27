// PROTOTYPE ONLY. The page list beside the rail: where Discord keeps a server's channels.
// A block gets a header with its own menu, then its pages one under another. A block may file
// pages under a plain heading. Help has a list too, without a menu. Home, Inbox and the page of an
// external block are places of their own and have none.
import {
  BookOpen,
  Building2,
  CheckSquare,
  ChevronDown,
  FileInput,
  Flag,
  Handshake,
  Keyboard,
  List,
  Newspaper,
  Plus,
  StickyNote,
  UserRound,
} from "lucide-react";
import { Fragment, type MouseEvent, type ReactElement, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { placeOf } from "../blocks/crm/connect/parts";
import { AfterPages, UnderPage } from "../blocks/crm/page-list";
import type { Block } from "../data";
import {
  go,
  HELP_PAGES,
  openOverlay,
  openSettings,
  takeOffRail,
  useBlocks,
  useManages,
  usePlace,
  useRailBlocks,
} from "../nav";
import { START_NAME, useStart } from "../pages/start-model";
import { PageIcon } from "../shared/page-icon";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { create, CREATE_KEYS, createsOf, pageGroups, returnToRail, useRail } from "./rail-model";

// ---------------------------------------------------------------- rows

// A row is its name in the second grey; the open one is a wash with the name in full.
const ROW =
  "group/line flex h-(--row-h) w-full min-w-0 items-center gap-2 rounded-lg px-2 text-left text-sm text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&>svg]:size-4 [&>svg]:shrink-0 [&>svg]:text-icon hover:[&>svg]:text-foreground";
const ROW_ACTIVE =
  "bg-(--wash-on) font-medium text-foreground hover:bg-(--wash-on) [&>svg]:text-foreground";
export const COUNT = "ml-auto shrink-0 pr-0.5 text-xs font-normal text-faint tabular-nums";

/** ⌘-click opens the place in a new tab. */
function visit(at: string) {
  return (event: MouseEvent) => go(at, { newTab: event.metaKey || event.ctrlKey });
}

export function Line({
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

/** A plain heading over some rows. It names them and does nothing else. */
function Heading({ children }: { children: ReactNode }) {
  return (
    <h3 className="truncate px-2 pt-(--space-4) pb-(--space-1-5) text-xs font-medium text-faint">
      {children}
    </h3>
  );
}

// ---------------------------------------------------------------- frame

function Frame({ header, children }: { header: ReactNode; children: ReactNode }) {
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      {header}
      <div className="hover-scrollbar flex min-h-0 flex-1 flex-col overflow-y-auto px-2 pt-(--space-2) pb-3">
        {children}
      </div>
    </div>
  );
}

export const HEADER =
  "press flex h-(--ctl) min-w-0 items-center gap-1.5 rounded-lg px-2 text-left text-base font-semibold tracking-tight outline-none hover:bg-(--wash-on) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-expanded:bg-(--wash-on)";

/** The name of what the column lists, as a button that opens its menu (Discord's server header). */
function Header({
  icon,
  title,
  menu,
  end,
}: {
  icon?: ReactNode;
  title: string;
  menu: (trigger: ReactElement) => ReactNode;
  end?: ReactNode;
}) {
  return (
    <div className="flex h-(--head-h) shrink-0 items-center justify-between gap-1 border-b border-hair px-2">
      {menu(
        <button type="button" className={HEADER}>
          {icon}
          <span className="truncate">{title}</span>
          <ChevronDown className="size-3.5 shrink-0 text-icon" />
        </button>,
      )}
      {end && <div className="flex shrink-0 items-center">{end}</div>}
    </div>
  );
}

// ---------------------------------------------------------------- one block

function BlockMenu({ block, trigger }: { block: Block; trigger: ReactElement }) {
  const manages = useManages();
  const { key, entries } = useRail();
  const isOff = useRailBlocks().off.some((entry) => entry.id === block.id);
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
          <DropdownMenuItem onClick={() => go(`b/${block.id}`, { newTab: true })}>
            Open in a new tab
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openSettings("you/notifications")}>
            Notifications
          </DropdownMenuItem>
          {block.id === "crm" && (
            <>
              <DropdownMenuItem onClick={() => openSettings(placeOf("mine"))}>
                Mail and calendar
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openOverlay("crm/trash")}>Trash</DropdownMenuItem>
            </>
          )}
          {block.kind === "native" && (
            <DropdownMenuItem onClick={() => openSettings(`blocks/${block.id}`)}>
              Settings
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        {block.id === "crm" && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem onClick={() => openOverlay("crm/import")}>
                Import a file
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openOverlay("crm/duplicates")}>
                Duplicates
              </DropdownMenuItem>
              <DropdownMenuItem onClick={() => openOverlay("crm/trash")}>Trash</DropdownMenuItem>
            </DropdownMenuGroup>
          </>
        )}
        {block.id !== "crm" && (
          <>
            {" "}
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              {isOff ? (
                <DropdownMenuItem onClick={() => returnToRail(key, entries, block.id)}>
                  Add to my rail
                </DropdownMenuItem>
              ) : (
                <DropdownMenuItem onClick={() => takeOffRail(block.id)}>
                  Remove from my rail
                </DropdownMenuItem>
              )}
              {manages && (
                <DropdownMenuItem onClick={() => openOverlay(`remove-block:${block.id}`)}>
                  Remove from workspace…
                </DropdownMenuItem>
              )}
            </DropdownMenuGroup>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "New" in the block's header. A chat app has no such button; every GTM tool we mapped does. */
const NEW_ICON: Record<string, ReactNode> = {
  Company: <Building2 />,
  Contact: <UserRound />,
  Deal: <Handshake />,
  Task: <CheckSquare />,
  Note: <StickyNote />,
  List: <List />,
  Import: <FileInput />,
};
function NewMenu({ block }: { block: Block }) {
  const crm = block.id === "crm";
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
            <Fragment key={thing}>
              {crm && thing === "Import" && <DropdownMenuSeparator />}
              <DropdownMenuItem onClick={() => create(block.id, thing)}>
                {crm && NEW_ICON[thing]}
                {crm && thing === "Import" ? "Import a file" : thing}
                {crm && CREATE_KEYS[thing] && (
                  <DropdownMenuShortcut>{CREATE_KEYS[thing]}</DropdownMenuShortcut>
                )}
              </DropdownMenuItem>
            </Fragment>
          ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BlockList({ block }: { block: Block }) {
  const place = usePlace();
  const here = place.kind === "block" && place.block === block.id;
  const current = here ? (place.section ?? block.sections[0]?.id) : undefined;

  return (
    <Frame
      header={
        <Header
          title={block.name}
          menu={(trigger) => <BlockMenu block={block} trigger={trigger} />}
          end={<NewMenu block={block} />}
        />
      }
    >
      {block.sections.length > 0 && (
        <nav aria-label={`${block.name} pages`} className="flex flex-col gap-px">
          {pageGroups(block).map((group) => (
            <div key={group.name ?? ""} className="flex flex-col gap-px">
              {group.name !== null && <Heading>{group.name}</Heading>}
              {group.pages.map((section) => (
                <Fragment key={section.id}>
                  <Line
                    icon={<PageIcon id={section.id} />}
                    label={section.name}
                    active={current === section.id}
                    onClick={visit(`b/${block.id}/${section.id}`)}
                    end={
                      section.count !== undefined ? (
                        <span className={COUNT}>{section.count}</span>
                      ) : undefined
                    }
                  />
                  {block.id === "crm" && (
                    <UnderPage page={section.id} open={current === section.id} />
                  )}
                </Fragment>
              ))}
            </div>
          ))}
          {block.id === "crm" && <AfterPages />}
        </nav>
      )}
    </Frame>
  );
}

// ---------------------------------------------------------------- help

const HELP_ICONS = { around: BookOpen, shortcuts: Keyboard, new: Newspaper };

function HelpList() {
  const place = usePlace();
  const manages = useManages();
  const start = useStart();
  return (
    <nav aria-label="Help pages" className="flex h-full min-h-0 w-full flex-col">
      <h2 className="flex h-(--head-h) shrink-0 items-center border-b border-hair px-(--space-4) text-base font-semibold">
        Help
      </h2>
      <div className="flex flex-col gap-0.5 p-(--space-2)">
        {HELP_PAGES.map((page) => {
          const Icon = HELP_ICONS[page.id];
          return (
            <Line
              key={page.id}
              icon={<Icon />}
              label={page.title}
              active={place.kind === "help" && place.page === page.id}
              onClick={visit(page.at)}
            />
          );
        })}
        {manages && !start.showing && (
          <>
            <span aria-hidden className="mx-(--space-2) my-(--space-1-5) h-px bg-hair" />
            <Line icon={<Flag />} label={`Show ${START_NAME}`} onClick={visit("start")} />
          </>
        )}
      </div>
    </nav>
  );
}

// ---------------------------------------------------------------- the column

/** What the list beside the page is about: a block, or Help. */
function useListed(): Block | "help" | undefined {
  const place = usePlace();
  const blocks = useBlocks();
  if (place.kind === "help") return "help";
  if (place.kind !== "block") return undefined;
  const block = blocks.find((entry) => entry.id === place.block);
  return block?.kind === "external" ? undefined : block;
}

/** True when the current place has a page list. */
export function useHasList(): boolean {
  return useListed() !== undefined;
}

/** The list for the current place, or nothing where there is none. A phone also asks for Help's. */
export function PageList({ help = false }: { help?: boolean }) {
  const here = useListed();
  const listed = help ? "help" : here;
  if (listed === undefined) return null;
  return listed === "help" ? <HelpList /> : <BlockList key={listed.id} block={listed} />;
}
