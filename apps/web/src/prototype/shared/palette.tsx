// PROTOTYPE ONLY. ⌘K: one window that searches the workspace and runs commands. Filters, results
// and a preview pane beside the list; typing also lists commands.
import { Command as CommandPrimitive } from "cmdk";
import {
  BookOpen,
  Bot,
  Building2,
  ChevronDown,
  Flag,
  Home,
  Inbox,
  Keyboard,
  Link2,
  Newspaper,
  PanelRight,
  Plus,
  Search,
  Server,
  UserRound,
  UsersRound,
  X,
  type LucideIcon,
} from "lucide-react";
import { Fragment, useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appOf } from "../apps";
import {
  allRecords,
  findRecord,
  INSTANCES,
  WORKSPACES,
  type Block,
  type RecordItem,
} from "../data";
import {
  addressOf,
  closeOverlay,
  go,
  HELP_PAGES,
  openBlock,
  openOverlay,
  openRecord,
  openSettings,
  switchWorkspace,
  takeSearchSeed,
  useAdministrator,
  useBlocks,
  useManages,
  useWorkspace,
  type HelpPage,
} from "../nav";
import { jump, RECENTS } from "../pages/home-data";
import { START_NAME } from "../pages/start-model";
import { create, createsOf } from "../shells/rail-model";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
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
import { Keys } from "../ui/kbd";
import { BlockIcon, WorkspaceAvatar } from "./identity";
import { PageIcon } from "./page-icon";

// ---------------------------------------------------------------- what can be found

type Kind = "place" | "block" | "page" | "record" | "elsewhere" | "workspace" | "action" | "create";

type Entry = {
  id: string;
  kind: Kind;
  title: string;
  /** What tells it apart from another result with the same name. */
  note?: string;
  /** What kind of thing it is, at the end of the row. */
  label: string;
  /** What the preview says about it. */
  about?: string;
  icon: ReactNode;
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
  text: `${draft.title} ${draft.note ?? ""} ${draft.about ?? ""} ${draft.label}`.toLowerCase(),
});

const tab = (newTab?: boolean) => (newTab ? { newTab: true } : {});
const title = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const HELP_LOOK: Record<HelpPage, { icon: LucideIcon; about: string }> = {
  around: { icon: BookOpen, about: "Blocks, search, and switching between workspaces." },
  shortcuts: {
    icon: Keyboard,
    about: "Use the keyboard to search, navigate and manage tabs.",
  },
  new: { icon: Newspaper, about: "What changed in Snowblocks lately." },
};

/** Everything the palette can reach from the current workspace, for this role. */
function useEntries(): Entry[] {
  const { workspace, instance } = useWorkspace();
  const blocks = useBlocks();
  const manages = useManages();
  const administrator = useAdministrator();
  const desktop = useTweak("host") === "app";

  return useMemo(() => {
    const list: Entry[] = [];
    const add = (draft: Draft) => list.push(entry(draft));
    const blockOf = (id: string) => blocks.find((block) => block.id === id);
    const place = (at: string, name: string, about: string, Icon: LucideIcon) =>
      add({
        id: `place:${at}`,
        kind: "place",
        title: name,
        label: "Page",
        about,
        icon: <Icon />,
        run: (newTab) => go(at, tab(newTab)),
      });

    for (const block of blocks) {
      const external = block.kind === "external";
      add({
        id: `block:${block.id}`,
        kind: "block",
        title: block.name,
        ...(external && block.external
          ? { note: block.personal ? `${block.external.host}, personal` : block.external.host }
          : {}),
        label: "Block",
        about: `${block.about} ${appOf(block.app)?.also ?? ""}`.trim(),
        icon: <BlockIcon block={block} />,
        block,
        run: (newTab) =>
          newTab && !external ? go(`b/${block.id}`, { newTab: true }) : openBlock(block),
      });
    }
    place("home", "Home", "Search, and the places you opened last.", Home);
    if (blocks.some((block) => block.kind !== "external"))
      place("inbox", "Inbox", "What needs you, and what happened.", Inbox);
    if (manages) place("start", START_NAME, "Choose your blocks and invite a teammate.", Flag);
    for (const page of HELP_PAGES) {
      place(page.at, page.title, HELP_LOOK[page.id].about, HELP_LOOK[page.id].icon);
    }
    for (const block of blocks) {
      for (const section of block.sections) {
        add({
          id: `page:${block.id}/${section.id}`,
          kind: "page",
          title: section.name,
          note: block.name,
          label: "Page",
          icon: <PageIcon id={section.id} />,
          block,
          section: section.id,
          run: (newTab) => go(`b/${block.id}/${section.id}`, tab(newTab)),
        });
      }
    }
    for (const record of WORKSPACES.flatMap(({ id }) => allRecords(id))) {
      if (record.ws === workspace.id) {
        const block = blockOf(record.block);
        if (!block) continue;
        add({
          id: `record:${record.ref}`,
          kind: "record",
          title: record.title,
          note: record.subtitle,
          label: title(record.type),
          icon: <BlockIcon block={block} />,
          block,
          record,
          run: () => openRecord(record.ref, { reveal: true }),
        });
      } else if (record.type === "company") {
        const other = WORKSPACES.find((candidate) => candidate.id === record.ws);
        if (!other || (!desktop && other.instance !== instance.id)) continue;
        add({
          id: `elsewhere:${record.ws}/${record.ref}`,
          kind: "elsewhere",
          title: record.title,
          note: other.name,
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
    for (const other of WORKSPACES) {
      const here = other.instance === instance.id;
      if (other.id === workspace.id || (!here && !desktop)) continue;
      const home = INSTANCES.find((candidate) => candidate.id === other.instance);
      const host = home?.kind === "local" ? "this machine" : home?.host;
      add({
        id: `workspace:${other.id}`,
        kind: "workspace",
        title: other.name,
        ...(here || !host ? {} : { note: host }),
        label: "Workspace",
        about: here ? "Switch to this workspace" : `Switch to this workspace at ${host ?? ""}`,
        icon: <Building2 />,
        run: () => switchWorkspace(other.id),
      });
    }
    for (const block of blocks) {
      for (const thing of createsOf(block.id)) {
        add({
          id: `create:${block.id}/${thing}`,
          kind: "create",
          title: `New ${thing.toLowerCase()}`,
          note: block.name,
          label: "Command",
          about: `Start one in ${block.name}`,
          icon: <Plus />,
          block,
          run: () => create(block.id, thing),
        });
      }
    }
    const command = (name: string, about: string, Icon: LucideIcon, run: () => void) =>
      add({
        id: `action:${name.toLowerCase().replaceAll(" ", "-")}`,
        kind: "action",
        title: name,
        label: "Command",
        about,
        icon: <Icon />,
        run,
      });
    command(
      manages ? "Add a block" : "Add to your rail",
      manages
        ? "From Snowblocks, an app you use or a custom one"
        : "Apps you use, and what is off your rail",
      Plus,
      () => openOverlay("add"),
    );
    command("Personal settings", "Theme, password and active sessions", UserRound, () =>
      openSettings("you/account"),
    );
    command("Workspace settings", "Workspace name and your role", Building2, () =>
      openSettings("workspace/general"),
    );
    command(
      "Snowblocks instance settings",
      administrator ? "Address, accounts and new workspaces" : "Address and your account",
      Server,
      () => openSettings("instance/overview"),
    );
    if (manages) {
      command("Team settings", "Members, their roles and invitations", UsersRound, () =>
        openSettings("workspace/general"),
      );
    }
    command("Connect a personal agent", "Let your own agent work here as you", Bot, () =>
      openSettings("you/agents"),
    );
    command("Join a workspace", "Use an invitation link you were sent", Link2, () =>
      openOverlay("entry/paste-link"),
    );
    if (administrator) {
      command("New workspace", "Start another workspace here", Plus, () =>
        openOverlay("new-workspace"),
      );
    }
    if (desktop) {
      command("Connections", "Every Snowblocks this app knows", Server, () =>
        openOverlay("entry/connections"),
      );
    }
    return list;
  }, [blocks, workspace.id, instance.id, manages, administrator, desktop]);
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
export function Right({ children, className }: { children?: ReactNode; className?: string }) {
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

export function Key({ keys, children }: { keys: string[]; children: ReactNode }) {
  return (
    <span className="flex items-center gap-1.5">
      <Keys keys={keys} />
      {children}
    </span>
  );
}

export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      className={cn(
        // Keys mean nothing on a phone.
        "flex h-(--strip-h) shrink-0 items-center gap-4 border-t px-(--space-3) text-xs text-text-2 max-sm:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A taller field than the shadcn one: the field is the hero of this window. */
export function BigField({
  autoFocus = true,
  value,
  onValueChange,
  placeholder,
  className,
}: {
  autoFocus?: boolean;
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={cn("flex items-center gap-3 px-(--space-4)", className)}>
      <Search className="size-4 shrink-0 text-icon" />
      <CommandPrimitive.Input
        autoFocus={autoFocus}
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
const CHIP_ON = "bg-(--wash-on) font-medium text-foreground";

/** What a result is, without going there. */
function PreviewPane({ item }: { item: Entry }) {
  const record = item.record;
  const block = item.block;
  const section = block?.sections.find(
    (candidate) => candidate.id === (record?.section ?? item.section),
  );
  const external = item.kind === "block" ? block?.external : undefined;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-(--space-3) overflow-y-auto p-(--space-4)">
      {block && item.kind === "block" ? (
        <BlockIcon block={block} variant="tile" size="lg" />
      ) : (
        <span className="flex text-icon [&_svg]:size-4">{item.icon}</span>
      )}
      <h2 className="type-title text-base wrap-anywhere">{item.title}</h2>
      {block && external ? (
        <div className="flex flex-col gap-(--space-3) text-xs text-text-2">
          <p className="font-mono wrap-anywhere">{addressOf(block)}</p>
          <p className="text-pretty">Shows its page here. You open the app from there.</p>
        </div>
      ) : (
        <p className="text-pretty text-text-2">
          {record
            ? record.subtitle
            : item.kind === "page"
              ? `A page in ${item.note ?? ""}`
              : item.about}
        </p>
      )}
      {record && (
        <dl className="grid grid-cols-[6.5rem_1fr] gap-x-3 gap-y-(--space-1-5) border-t pt-(--space-3) text-sm">
          {record.fields.slice(0, 6).map(([label, value]) => (
            <Fragment key={label}>
              <dt className="text-text-2">{label}</dt>
              <dd className="min-w-0 truncate">{value}</dd>
            </Fragment>
          ))}
        </dl>
      )}
      {item.kind === "block" && block && block.sections.length > 0 && (
        <ul className="flex flex-col gap-1 border-t pt-(--space-3) text-sm">
          {block.sections.map((page) => (
            <li key={page.id} className="flex items-center gap-2 text-icon">
              <PageIcon id={page.id} />
              <span className="text-foreground">{page.name}</span>
              {page.count !== undefined && (
                <span className="ml-auto text-text-2 tabular-nums">{page.count}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {record && (
        <p className="text-xs text-pretty text-text-2">
          {item.kind === "elsewhere"
            ? `In ${item.note ?? ""}. Opening it switches the workspace.`
            : [block?.name, section?.name, `updated ${record.updated.toLowerCase()}`]
                .filter(Boolean)
                .join(" · ")}
        </p>
      )}
    </div>
  );
}

const FOUND: Kind[] = ["place", "block", "page", "record", "elsewhere", "workspace"];
const COMMANDS: Kind[] = ["create", "action"];

function Previewed() {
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
  // Commands are neither records nor pages, so those filters hide them.
  const commands = term && only === "all" ? find(pool(COMMANDS), term) : [];
  // Before anything is typed: the same places as on Home, then everything except records, of
  // which there are too many, and what a block can create.
  const recents = (RECENTS[workspace.id] ?? []).flatMap((recent): Entry[] => {
    const block = blocks.find((candidate) => candidate.id === recent.block);
    if (!block) return [];
    const { jump: to } = recent;
    const ref = to.to === "record" ? to.ref : to.to === "place" ? to.peek : undefined;
    const record = ref ? findRecord(workspace.id, ref) : undefined;
    return [
      {
        id: `recent:${recent.block}/${recent.title}`,
        kind: record ? "record" : "page",
        title: recent.title,
        note: block.name,
        label: record ? title(record.type) : "Page",
        icon: <BlockIcon block={block} />,
        block,
        ...(record ? { record } : {}),
        text: "",
        run: () => jump(to),
      },
    ];
  });
  const others = entries.filter(
    (candidate) => !["record", "elsewhere", "create", "page"].includes(candidate.kind),
  );
  // Whoever types "new deal" wants the command more than a deal about something new.
  const first = commands.some((one) => one.title.toLowerCase().startsWith(term.toLowerCase()));
  const found = first ? [...commands, ...hits] : [...hits, ...commands];
  const shown = searching ? found : [...recents, ...others];
  const highlighted = shown.find((candidate) => candidate.id === active);
  const inBlock = blocks.find((block) => block.id === within);
  const pick = (chosen: Entry, newTab = false) => {
    closeOverlay();
    chosen.run(newTab);
  };

  // One line a row: what it is, a quieter note that tells it apart, and its kind at the edge.
  const line = (item: Entry) => (
    <CommandItem
      key={item.id}
      value={item.id}
      onSelect={() => pick(item)}
      className="h-(--result-h) gap-2.5 max-sm:h-11"
    >
      <span className="flex shrink-0 text-icon">{item.icon}</span>
      <span className="min-w-0 truncate">
        <Marked text={item.title} query={term} />
      </span>
      {item.note && <span className="max-w-1/2 shrink-0 truncate text-text-2">{item.note}</span>}
      <Right className="max-sm:hidden">{item.label}</Right>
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
      <div className="flex h-(--find-h) shrink-0 items-center border-b pr-(--space-2)">
        <BigField
          value={query}
          onValueChange={setQuery}
          placeholder={`Search ${workspace.name}`}
          className="h-full min-w-0 flex-1"
        />
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Show preview"
          aria-pressed={pane}
          onClick={() => setPane((value) => !value)}
          className="text-icon max-sm:hidden"
        >
          <PanelRight />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Close search"
          onClick={closeOverlay}
          className="text-icon sm:hidden"
        >
          <X />
        </Button>
      </div>
      <div className="flex h-[min(56dvh,24rem)] min-h-0 max-sm:h-auto max-sm:flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Filters wait until there is something to filter. */}
          {searching && (
            <div className="flex shrink-0 items-center gap-0.5 px-2 pt-(--space-2)">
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
          <CommandList className="h-full max-h-none min-w-0 flex-1 p-(--space-2)">
            <CommandEmpty>No matches</CommandEmpty>
            {searching ? (
              <>
                {!first && hits.length > 0 && <CommandGroup>{hits.map(line)}</CommandGroup>}
                {commands.length > 0 && (
                  <CommandGroup heading="Commands">{commands.map(line)}</CommandGroup>
                )}
                {first && hits.length > 0 && <CommandGroup>{hits.map(line)}</CommandGroup>}
              </>
            ) : (
              <>
                {recents.length > 0 && (
                  <CommandGroup heading="Recent">{recents.map(line)}</CommandGroup>
                )}
                <CommandGroup heading={recents.length > 0 ? "Everything else" : undefined}>
                  {others.map(line)}
                </CommandGroup>
              </>
            )}
          </CommandList>
        </div>
        {pane && highlighted && (
          <aside
            aria-label="Preview"
            className="flex w-80 max-w-[42%] shrink-0 flex-col border-l bg-(--wash) max-sm:hidden"
          >
            <PreviewPane item={highlighted} />
          </aside>
        )}
      </div>
      <Foot>
        <Key keys={["↑", "↓"]}>Select</Key>
        <Key keys={["↵"]}>Open</Key>
        {highlighted && ["place", "block", "page"].includes(highlighted.kind) && (
          <Key keys={["⌘", "↵"]}>New tab</Key>
        )}
      </Foot>
    </Command>
  );
}

// ---------------------------------------------------------------- the dialog

/** ⌘K, `/`, the search button and Home's field all open this one window, in the same place. */
export function CommandPalette() {
  const open = useProto((s) => s.overlay === "palette");
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeOverlay();
      }}
    >
      <DialogHeader className="sr-only">
        <DialogTitle>Search</DialogTitle>
        <DialogDescription>
          Go to a block, find a record, switch workspace or run a command.
        </DialogDescription>
      </DialogHeader>
      <DialogContent
        showCloseButton={false}
        className="overflow-hidden rounded-2xl p-0 max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none max-sm:border-0 sm:max-w-4xl"
      >
        <Previewed />
      </DialogContent>
    </Dialog>
  );
}
