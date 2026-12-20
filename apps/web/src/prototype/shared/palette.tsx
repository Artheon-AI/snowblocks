// PROTOTYPE ONLY. ⌘K: one window that searches the workspace and runs commands. Filters, results
// and a preview pane beside the list, as Notion's search has them; typing also lists commands.
import { Command as CommandPrimitive } from "cmdk";
import {
  Bot,
  ChevronDown,
  CornerDownRight,
  Home,
  Inbox,
  LayoutGrid,
  PanelRight,
  Plus,
  Search,
  Settings,
  UserPlus,
} from "lucide-react";
import { Fragment, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { RECORDS, WORKSPACES, type Block, type RecordItem } from "../data";
import {
  closeOverlay,
  getSearchOrigin,
  go,
  openBlock,
  openOverlay,
  openRecord,
  openSettings,
  switchWorkspace,
  takeSearchSeed,
  useBlocks,
  useResume,
  useWorkspace,
} from "../nav";
import { createsOf } from "../shells/rail-model";
import { store, useProto } from "../state";
import { Button } from "../ui/button";
import { Command, CommandEmpty, CommandGroup, CommandItem, CommandList } from "../ui/command";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { BlockIcon, WorkspaceAvatar } from "./identity";
import { PageIcon } from "./page-icon";

// ---------------------------------------------------------------- what can be found

type Kind =
  | "recent"
  | "place"
  | "block"
  | "page"
  | "record"
  | "elsewhere"
  | "workspace"
  | "action"
  | "create";

type Entry = {
  id: string;
  kind: Kind;
  title: string;
  /** Secondary text beside the title. */
  note?: string;
  /** Where it lives: a block or a workspace. */
  scope?: string;
  /** What kind of thing it is, in a word. */
  label: string;
  icon: ReactNode;
  /** Its shortcut elsewhere in the app. No row draws it yet. */
  keys?: string;
  /** Everything a query can match, in lower case. */
  text: string;
  run: (newTab?: boolean) => void;
  record?: RecordItem;
  block?: Block;
  section?: string;
};

type Draft = Omit<Entry, "text">;

const entry = (draft: Draft): Entry => ({
  ...draft,
  text: `${draft.title} ${draft.note ?? ""} ${draft.scope ?? ""} ${draft.label}`.toLowerCase(),
});

const tab = (newTab?: boolean) => (newTab ? { newTab: true } : {});
const title = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const stops = (what: string) =>
  toast(what, {
    description: "The prototype stops here. The form belongs to the block.",
    id: "new",
  });

/** Everything the palette can reach from the current workspace. */
function useEntries(): Entry[] {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const resume = useResume();

  return useMemo(() => {
    const list: Entry[] = [];
    const add = (draft: Draft) => list.push(entry(draft));
    const blockOf = (id: string) => blocks.find((block) => block.id === id);

    resume.forEach((item, index) =>
      add({
        id: `recent:${index}`,
        kind: "recent",
        title: item.title,
        note: item.note,
        scope: item.when,
        label: item.where,
        icon: <CornerDownRight />,
        run: (newTab) => go(item.at, { peek: item.peek ?? null, ...tab(newTab) }),
      }),
    );
    add({
      id: "place:home",
      kind: "place",
      title: "Home",
      label: "Place",
      icon: <Home />,
      keys: "G H",
      run: (newTab) => go("home", tab(newTab)),
    });
    add({
      id: "place:inbox",
      kind: "place",
      title: "Inbox",
      label: "Place",
      icon: <Inbox />,
      keys: "G I",
      run: (newTab) => go("inbox", tab(newTab)),
    });
    for (const block of blocks) {
      const external = block.kind === "external";
      add({
        id: `block:${block.id}`,
        kind: "block",
        title: block.name,
        note: block.about,
        label: external ? "External block" : "Block",
        icon: <BlockIcon block={block} />,
        block,
        run: (newTab) =>
          newTab && !external ? go(`b/${block.id}`, { newTab: true }) : openBlock(block),
      });
    }
    for (const block of blocks) {
      for (const section of block.sections) {
        add({
          id: `page:${block.id}/${section.id}`,
          kind: "page",
          title: section.name,
          scope: block.name,
          label: "Page",
          icon: <PageIcon id={section.id} />,
          block,
          section: section.id,
          run: (newTab) => go(`b/${block.id}/${section.id}`, tab(newTab)),
        });
      }
    }
    for (const record of RECORDS) {
      if (record.ws === workspace.id) {
        const block = blockOf(record.block);
        if (!block) continue;
        add({
          id: `record:${record.ref}`,
          kind: "record",
          title: record.title,
          note: record.subtitle,
          scope: block.name,
          label: title(record.type),
          icon: <BlockIcon block={block} />,
          block,
          record,
          run: () => openRecord(record.ref, { reveal: true }),
        });
      } else if (record.type === "company") {
        const other = WORKSPACES.find((candidate) => candidate.id === record.ws);
        if (!other) continue;
        add({
          id: `elsewhere:${record.ws}/${record.ref}`,
          kind: "elsewhere",
          title: record.title,
          note: record.subtitle,
          scope: other.name,
          label: title(record.type),
          icon: <WorkspaceAvatar workspace={other} size="xs" />,
          record,
          run: () => {
            switchWorkspace(other.id);
            if (store.get().ws === other.id) openRecord(record.ref, { reveal: true });
          },
        });
      }
    }
    WORKSPACES.forEach((other, index) =>
      add({
        id: `workspace:${other.id}`,
        kind: "workspace",
        title: other.name,
        ...(other.id === workspace.id ? { note: "You are here" } : {}),
        label: "Workspace",
        icon: <WorkspaceAvatar workspace={other} size="xs" />,
        keys: `⌃${index + 1}`,
        run: () => switchWorkspace(other.id),
      }),
    );
    for (const block of blocks) {
      for (const thing of createsOf(block.id)) {
        add({
          id: `create:${block.id}/${thing}`,
          kind: "create",
          title: `New ${thing.toLowerCase()}`,
          scope: block.name,
          label: "Create",
          icon: <Plus />,
          block,
          run: () => stops(`New ${thing.toLowerCase()}`),
        });
      }
    }
    const action = (id: string, name: string, icon: ReactNode, run: () => void, keys?: string) =>
      add({
        id: `action:${id}`,
        kind: "action",
        title: name,
        label: "Action",
        icon,
        run,
        ...(keys ? { keys } : {}),
      });
    action("catalogue", "Add a block", <LayoutGrid />, () => openOverlay("catalogue"));
    action("invite", "Invite people", <UserPlus />, () => openOverlay("invite"));
    action("workspace", "New workspace", <Plus />, () => openOverlay("new-workspace"));
    action("settings", "Open settings", <Settings />, () => openSettings("you/profile"), "⌘,");
    action("agent", "Connect a personal agent", <Bot />, () => openSettings("you/agents"));
    return list;
  }, [blocks, resume, workspace.id]);
}

/** Entries that match every word of the query, best first. An empty query matches everything. */
function find(entries: Entry[], query: string, titleOnly = false): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return entries;
  const scored: [Entry, number][] = [];
  for (const candidate of entries) {
    const name = candidate.title.toLowerCase();
    const hay = titleOnly ? name : candidate.text;
    if (!words.every((word) => hay.includes(word))) continue;
    const score = name.startsWith(first)
      ? 3
      : name.split(/\s+/).some((word) => word.startsWith(first))
        ? 2
        : name.includes(first)
          ? 1
          : 0;
    scored.push([candidate, score]);
  }
  return scored.sort((a, b) => b[1] - a[1]).map(([candidate]) => candidate);
}

// ---------------------------------------------------------------- shared parts

/** The right edge of a row. It also keeps the row's check mark from taking room. */
function Right({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <span
      data-slot="command-shortcut"
      className={cn(
        "ml-auto flex shrink-0 items-center gap-1.5 pl-3 text-xs text-muted-foreground",
        className,
      )}
    >
      {children}
    </span>
  );
}

function Key({ keys, children }: { keys: string; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Kbd>{keys}</Kbd>
      {children}
    </span>
  );
}

function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        // Keys mean nothing on a phone.
        "flex min-h-9 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-t px-3 py-1.5 text-xs text-muted-foreground max-sm:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}

const NOTHING = "Nothing matches. Try a company, a person or a block.";

/** A taller field than the shadcn one: the field is the hero of this window. */
function BigField({
  value,
  onValueChange,
  placeholder,
  className,
}: {
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 px-4", className)}>
      <Search className="size-[1.125rem] shrink-0 text-muted-foreground" />
      <CommandPrimitive.Input
        autoFocus
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground"
      />
    </div>
  );
}

// ---------------------------------------------------------------- search with a preview (Notion)

/** The query's first word, set in bold where a title holds it. */
function Marked({ text, query }: { text: string; query: string }) {
  const word = query.trim().split(/\s+/)[0] ?? "";
  const index = word ? text.toLowerCase().indexOf(word.toLowerCase()) : -1;
  if (index < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, index)}
      <span className="font-semibold">{text.slice(index, index + word.length)}</span>
      {text.slice(index + word.length)}
    </>
  );
}

/** One of the filters under the field. They read as text until one is on. */
function Chip({
  on,
  children,
  onClick,
}: {
  on: boolean;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(CHIP, on && CHIP_ON)}
    >
      {children}
    </button>
  );
}
const CHIP =
  "inline-flex h-6 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";
const CHIP_ON = "bg-muted font-medium text-foreground";

function PreviewPane({ item }: { item: Entry | undefined }) {
  if (!item) {
    return (
      <p className="m-auto max-w-48 text-center text-[13px] text-muted-foreground">
        Move through the results to look at one before you open it.
      </p>
    );
  }
  const record = item.record;
  const block = item.block;
  const section = block?.sections.find(
    (candidate) => candidate.id === (record?.section ?? item.section),
  );
  const crumbs = [
    item.kind === "elsewhere" ? item.scope : item.kind === "recent" ? item.label : block?.name,
    record ? section?.name : null,
  ]
    .filter(Boolean)
    .join(" › ");
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
      {crumbs && <p className="truncate text-xs text-muted-foreground">{crumbs}</p>}
      <div className="flex items-start gap-2.5">
        {block && item.kind === "block" ? (
          <BlockIcon block={block} variant="tile" size="lg" />
        ) : (
          <span className="mt-0.5 flex size-5 items-center justify-center text-muted-foreground [&_svg]:size-4">
            {item.icon}
          </span>
        )}
        <div className="min-w-0">
          <p className="text-[15px] leading-snug font-semibold">{item.title}</p>
          <p className="text-[13px] text-muted-foreground">
            {record
              ? record.subtitle
              : item.kind === "page"
                ? `A page in ${item.scope}`
                : item.note || item.label}
          </p>
        </div>
      </div>
      {record && (
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-1.5 border-t pt-3 text-[13px]">
          {record.fields.slice(0, 6).map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0 truncate">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {item.kind === "block" && block && block.sections.length > 0 && (
        <ul className="flex flex-col gap-1 border-t pt-3 text-[13px]">
          {block.sections.map((page) => (
            <li key={page.id} className="flex items-center gap-2 text-muted-foreground">
              <PageIcon id={page.id} />
              <span className="text-foreground">{page.name}</span>
              {page.count !== undefined && (
                <span className="ml-auto tabular-nums">{page.count}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {item.kind === "page" && section?.count !== undefined && (
        <p className="border-t pt-3 text-[13px] text-muted-foreground">
          {section.count} in this page.
        </p>
      )}
      {item.kind === "elsewhere" && (
        <p className="border-t pt-3 text-[13px] text-muted-foreground">
          In {item.scope}. Opening it switches workspace.
        </p>
      )}
      <p className="mt-auto pt-2 text-xs text-muted-foreground">
        {record
          ? `Updated ${record.updated.toLowerCase()}`
          : item.kind === "recent"
            ? item.scope
            : ""}
      </p>
    </div>
  );
}

const FOUND: Kind[] = ["place", "block", "page", "record", "elsewhere", "workspace"];
const COMMANDS: Kind[] = ["create", "action"];

/** The preview pane is this wide, so the list beside it is as wide as Home's field. */
/** The preview is this wide, and gives up a little before it gives up its place. */
const PANE = 320;
const PANE_MIN = 264;

/** `room` is how wide the preview may be; nothing draws it when there is none. */
function Previewed({ room }: { room: number }) {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const entries = useEntries();
  const [query, setQuery] = useState(takeSearchSeed);
  const [active, setActive] = useState("");
  const [only, setOnly] = useState<"all" | "records" | "pages">("all");
  const [within, setWithin] = useState("any");
  const [pane, setPane] = useState(true);
  const term = query.trim();
  const kinds: Kind[] =
    only === "records"
      ? ["record", "elsewhere"]
      : only === "pages"
        ? ["place", "block", "page"]
        : FOUND;
  const pool = (of: Kind[]) =>
    entries.filter(
      (candidate) =>
        of.includes(candidate.kind) && (within === "any" || candidate.block?.id === within),
    );
  const filtered = only !== "all" || within !== "any";
  const searching = term !== "" || filtered;
  const hits = searching ? find(pool(kinds), term) : [];
  // Commands come once something is typed. They are neither records nor pages, so those filters
  // hide them.
  const commands = term && only === "all" ? find(pool(COMMANDS), term) : [];
  const recents = [
    ...entries.filter((candidate) => candidate.kind === "recent"),
    ...entries.filter((candidate) => candidate.kind === "record").slice(0, 5),
  ];
  const shown = searching ? [...hits, ...commands] : recents;
  const highlighted = shown.find((candidate) => candidate.id === active);
  // A command has nothing to look at, so the pane falls back to its hint.
  const previewed = highlighted && COMMANDS.includes(highlighted.kind) ? undefined : highlighted;
  const inBlock = blocks.find((block) => block.id === within);
  const pick = (chosen: Entry, newTab = false) => {
    closeOverlay();
    chosen.run(newTab);
  };

  // One line a row: what it is, a quieter note, and where it lives at the right edge. The rest is
  // the preview's to show.
  const line = (item: Entry) => (
    <CommandItem key={item.id} value={item.id} onSelect={() => pick(item)} className="h-9 gap-2.5">
      <span className="flex shrink-0 text-muted-foreground">{item.icon}</span>
      <span className="shrink-0 truncate">
        <Marked text={item.title} query={term} />
      </span>
      {item.note && (
        <span className="min-w-0 truncate text-[13px] text-muted-foreground max-sm:hidden">
          {item.note}
        </span>
      )}
      <Right>{item.scope ?? item.label}</Right>
    </CommandItem>
  );

  return (
    <Command
      shouldFilter={false}
      loop
      value={active}
      onValueChange={setActive}
      onKeyDown={(event) => {
        // ⌘↵ opens the highlighted row in a new tab. Tab stays in the field.
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          if (!highlighted) return;
          event.preventDefault();
          pick(highlighted, true);
        } else if (event.key === "Tab") event.preventDefault();
      }}
      className="p-0"
    >
      <div className="flex h-(--field-h,3rem) shrink-0 items-center border-b pr-2">
        <BigField
          value={query}
          onValueChange={setQuery}
          placeholder={`Search ${workspace.name}`}
          className="h-full min-w-0 flex-1"
        />
        {room > 0 && (
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={pane ? "Hide the preview" : "Show the preview"}
            aria-pressed={pane}
            onClick={() => setPane((value) => !value)}
            className="hidden text-muted-foreground md:inline-flex"
          >
            <PanelRight />
          </Button>
        )}
      </div>
      <div className="flex h-(--list-h,min(56vh,24rem)) min-h-0">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Filters wait until there is something to filter. */}
          {searching && (
            <div className="flex shrink-0 items-center gap-0.5 px-2 pt-2">
              <Chip on={only === "all"} onClick={() => setOnly("all")}>
                All
              </Chip>
              <Chip on={only === "records"} onClick={() => setOnly("records")}>
                Records
              </Chip>
              <Chip on={only === "pages"} onClick={() => setOnly("pages")}>
                Pages
              </Chip>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button type="button" className={cn(CHIP, "ml-auto", inBlock && CHIP_ON)}>
                      {inBlock ? `In ${inBlock.name}` : "Any block"}
                      <ChevronDown className="size-3" />
                    </button>
                  }
                />
                <DropdownMenuContent align="end" className="min-w-44">
                  <DropdownMenuRadioGroup
                    value={within}
                    onValueChange={(next) => setWithin(String(next))}
                  >
                    <DropdownMenuRadioItem value="any">Any block</DropdownMenuRadioItem>
                    <DropdownMenuSeparator />
                    {blocks
                      .filter((block) => block.kind !== "external")
                      .map((block) => (
                        <DropdownMenuRadioItem key={block.id} value={block.id}>
                          {block.name}
                        </DropdownMenuRadioItem>
                      ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          )}
          <CommandList className="h-full max-h-none min-w-0 flex-1 p-1">
            <CommandEmpty>{NOTHING}</CommandEmpty>
            {searching ? (
              <>
                {hits.length > 0 && <CommandGroup>{hits.map(line)}</CommandGroup>}
                {commands.length > 0 && (
                  <CommandGroup heading="Commands">{commands.map(line)}</CommandGroup>
                )}
              </>
            ) : (
              <CommandGroup heading="Recent">{recents.map(line)}</CommandGroup>
            )}
          </CommandList>
        </div>
        {pane && room > 0 && (
          <aside
            style={{ width: room }}
            className="hidden shrink-0 flex-col border-l bg-muted/30 md:flex"
          >
            <PreviewPane item={previewed} />
          </aside>
        )}
      </div>
      <Foot>
        <Key keys="↑↓">Select</Key>
        <Key keys="↵">Open</Key>
        <Key keys="⌘↵">New tab</Key>
      </Foot>
    </Command>
  );
}

// ---------------------------------------------------------------- the dialog

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

/**
 * ⌘K, `/` and the search button all open this one window. Opened on Home, it can grow out of
 * Home's field instead ("search-from-home"): its own field lands exactly on that one, the list
 * drops down under it and the preview folds out to the right.
 */
export function CommandPalette() {
  const open = useProto((s) => s.overlay === "palette");
  const origin = getSearchOrigin();
  let room = PANE;
  let style: CSSProperties | undefined;
  if (origin) {
    const foot = 37;
    const free = window.innerWidth - origin.left - origin.width - 16;
    room = free >= PANE_MIN ? Math.min(PANE, free) : 0;
    const list = clamp(window.innerHeight - origin.top - origin.height - foot - 24, 224, 384);
    style = {
      top: Math.min(origin.top, window.innerHeight - origin.height - list - foot - 16),
      left: origin.left,
      width: origin.width + room,
      "--list-h": `${String(list)}px`,
      "--field-h": `${String(origin.height)}px`,
      "--unfold-right": `${String(room)}px`,
      "--unfold-radius": origin.pill ? "1.5rem" : "1rem",
    } as CSSProperties;
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeOverlay();
      }}
    >
      <DialogHeader className="sr-only">
        <DialogTitle>Search and commands</DialogTitle>
        <DialogDescription>
          Go to a block, find a record, switch workspace or run a command.
        </DialogDescription>
      </DialogHeader>
      <DialogContent
        showCloseButton={false}
        style={style}
        className={cn(
          "translate-y-0 overflow-hidden rounded-xl p-0",
          origin
            ? "max-w-none translate-x-0 sm:max-w-none data-open:animate-unfold motion-reduce:data-open:animate-none"
            : "top-[14%] sm:max-w-4xl",
        )}
      >
        <Previewed room={room} />
      </DialogContent>
    </Dialog>
  );
}
