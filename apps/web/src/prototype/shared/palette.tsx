// PROTOTYPE ONLY. ⌘K: search and commands, in the five forms the `palette` tweak compares.
//
//   mixed     one list of places, records and actions (Attio)
//   switcher  navigation only, with prefixes (Discord's Quick Switcher)
//   tabs      a tab for each kind under the field (n8n, HighLevel)
//   preview   filters, results and a preview pane (Notion)
//   context   commands for what is open, with second steps (Linear); search moves to `/`
import { Command as CommandPrimitive } from "cmdk";
import {
  Bell,
  Bot,
  CheckCheck,
  CornerDownRight,
  ExternalLink,
  Home,
  Inbox,
  LayoutGrid,
  Link2,
  ListFilter,
  PanelRight,
  Plus,
  Search,
  Settings,
  Signal,
  UserPlus,
  UserRound,
  Zap,
} from "lucide-react";
import { Fragment, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import {
  AGENT,
  findRecord,
  PEOPLE,
  RECORDS,
  WORKSPACES,
  type Block,
  type RecordItem,
} from "../data";
import {
  closeOverlay,
  go,
  openBlock,
  openOverlay,
  openRecord,
  openSearch,
  openSettings,
  switchWorkspace,
  takeSearchSeed,
  useBlocks,
  useInbox,
  usePlace,
  useResume,
  useWorkspace,
} from "../nav";
import { DATA_PROMPT } from "../pages/start-model";
import { createsOf } from "../shells/rail-model";
import { store, useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "../ui/command";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Kbd } from "../ui/kbd";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "./identity";
import { PageIcon } from "./page-icon";

// ---------------------------------------------------------------- what can be found

type Kind =
  | "recent"
  | "needs"
  | "place"
  | "block"
  | "page"
  | "record"
  | "elsewhere"
  | "workspace"
  | "action"
  | "create";

type Step = {
  title: string;
  options: { label: string; note?: string; icon?: ReactNode; run: () => void }[];
};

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
  keys?: string;
  /** Everything a query can match, in lower case. */
  text: string;
  run: (newTab?: boolean) => void;
  /** A command that asks one more question before it runs. */
  step?: Step;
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
  const { needsYou } = useInbox();
  const creating = useTweak("quick-create") === "palette";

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
    needsYou.forEach((item) =>
      add({
        id: `needs:${item.id}`,
        kind: "needs",
        title: item.title,
        scope: item.when,
        label: "Needs you",
        icon: <Bell />,
        run: () => go(`inbox/${item.id}`),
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
    if (creating) {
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
  }, [blocks, creating, needsYou, resume, workspace.id]);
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

function askAgent(question: string): void {
  closeOverlay();
  toast(`Copied for ${AGENT.name}`, { description: question, id: "ask" });
}

/** Query, highlight and keys that every form shares. */
function usePalette(seed: string | (() => string) = takeSearchSeed) {
  const [query, setQuery] = useState(seed);
  const [active, setActive] = useState("");
  const asking = useTweak("palette-ask") === "row";
  const pick = (chosen: Entry, newTab = false) => {
    closeOverlay();
    chosen.run(newTab);
  };
  /** ⌘↵ opens the highlighted row in a new tab. Tab changes kind, or hands the query to the agent. */
  const keys = (visible: Entry[], onTab?: (back: boolean) => void) => (event: KeyboardEvent) => {
    if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
      const chosen = visible.find((candidate) => candidate.id === active);
      if (!chosen) return;
      event.preventDefault();
      pick(chosen, true);
    } else if (event.key === "Tab") {
      event.preventDefault();
      if (onTab) onTab(event.shiftKey);
      else if (asking && query.trim()) askAgent(query.trim());
    }
  };
  return { query, setQuery, active, setActive, pick, keys, asking };
}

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

function Row({
  item,
  onPick,
  category = false,
}: {
  item: Entry;
  onPick: (item: Entry) => void;
  /** Show what kind of thing it is in place of its note, as a flat mixed list needs. */
  category?: boolean;
}) {
  const external = item.block?.kind === "external" && item.kind === "block";
  return (
    <CommandItem value={item.id} onSelect={() => onPick(item)}>
      {item.icon}
      <span className="truncate">{item.title}</span>
      {external && <OpensOutside />}
      {category ? (
        <span className="shrink-0 text-xs text-muted-foreground">{item.label}</span>
      ) : (
        item.note &&
        item.kind !== "block" && (
          <span className="truncate text-muted-foreground max-sm:hidden">{item.note}</span>
        )
      )}
      <Right>{item.keys ?? item.scope}</Right>
    </CommandItem>
  );
}

function AskRow({ question }: { question: string }) {
  return (
    <CommandItem value="ask" onSelect={() => askAgent(question)}>
      <Bot />
      <span className="shrink-0">Ask {AGENT.name}</span>
      <span className="truncate text-muted-foreground">“{question}”</span>
      <Right>
        <Kbd>Tab</Kbd>
      </Right>
    </CommandItem>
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

/** A taller field than the shadcn one, for the forms whose sources make the field the hero. */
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
        // The search window can replace the commands in place, so it takes the caret itself.
        autoFocus
        value={value}
        onValueChange={onValueChange}
        placeholder={placeholder}
        className="h-full min-w-0 flex-1 bg-transparent text-base outline-hidden placeholder:text-muted-foreground"
      />
    </div>
  );
}

// ---------------------------------------------------------------- one list (Attio)

function Mixed() {
  const { workspace } = useWorkspace();
  const entries = useEntries();
  const palette = usePalette();
  const { query } = palette;
  const hits = find(entries, query.trim());
  const groups: [string, Kind[]][] = [
    ["Where you were", ["recent"]],
    ["Needs you", ["needs"]],
    ["Go to", ["place", "block", "page"]],
    [`Records in ${workspace.name}`, ["record"]],
    ["In your other workspaces", ["elsewhere"]],
    ["Switch workspace", ["workspace"]],
    ["Create", ["create"]],
    ["Do", ["action"]],
  ];
  const asked = palette.asking && query.trim() !== "";
  return (
    <Command
      shouldFilter={false}
      loop
      value={palette.active}
      onValueChange={palette.setActive}
      onKeyDown={palette.keys(hits)}
    >
      <CommandInput
        value={query}
        onValueChange={palette.setQuery}
        placeholder={
          palette.asking
            ? `Search ${workspace.name}, run a command or ask`
            : `Search ${workspace.name} or type a command`
        }
      />
      <CommandList className="max-h-[min(60vh,28rem)]">
        {!asked && <CommandEmpty>{NOTHING}</CommandEmpty>}
        {groups.map(([heading, kinds]) => {
          const rows = hits.filter((hit) => kinds.includes(hit.kind));
          if (rows.length === 0) return null;
          return (
            <CommandGroup key={heading} heading={heading}>
              {rows.map((hit) => (
                <Row key={hit.id} item={hit} onPick={palette.pick} />
              ))}
            </CommandGroup>
          );
        })}
        {asked && (
          <CommandGroup heading="Ask">
            <AskRow question={query.trim()} />
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

// ---------------------------------------------------------------- quick switcher (Discord)

const PREFIXES: Record<string, { kinds: Kind[]; name: string }> = {
  "*": { kinds: ["block"], name: "blocks" },
  "#": { kinds: ["page"], name: "pages" },
  "@": { kinds: ["record", "elsewhere"], name: "records" },
  "!": { kinds: ["workspace"], name: "workspaces" },
};
const PLACES: Kind[] = ["place", "block", "page", "record", "elsewhere", "workspace"];

function Switcher() {
  const entries = useEntries();
  const palette = usePalette();
  const { query } = palette;
  const prefix = PREFIXES[query.charAt(0)];
  const term = (prefix ? query.slice(1) : query).trim();
  const typed = query.trim() !== "";
  const hits = typed
    ? find(
        entries.filter((candidate) => (prefix?.kinds ?? PLACES).includes(candidate.kind)),
        term,
      ).slice(0, 14)
    : entries.filter((candidate) => candidate.kind === "recent" || candidate.kind === "needs");
  const asked = palette.asking && term !== "";
  return (
    <Command
      shouldFilter={false}
      loop
      value={palette.active}
      onValueChange={palette.setActive}
      onKeyDown={palette.keys(hits)}
      className="p-0"
    >
      <BigField
        value={query}
        onValueChange={palette.setQuery}
        placeholder="Where would you like to go?"
        className="h-14 border-b"
      />
      <CommandList className="max-h-[min(56vh,24rem)] p-1">
        {!asked && <CommandEmpty>{NOTHING}</CommandEmpty>}
        {typed ? (
          hits.length > 0 && (
            <CommandGroup heading={prefix ? `Searching ${prefix.name}` : undefined}>
              {hits.map((hit) => (
                <Row key={hit.id} item={hit} onPick={palette.pick} category />
              ))}
            </CommandGroup>
          )
        ) : (
          <>
            <CommandGroup heading="Where you were">
              {hits
                .filter((hit) => hit.kind === "recent")
                .map((hit) => (
                  <Row key={hit.id} item={hit} onPick={palette.pick} />
                ))}
            </CommandGroup>
            {hits.some((hit) => hit.kind === "needs") && (
              <CommandGroup heading="Needs you">
                {hits
                  .filter((hit) => hit.kind === "needs")
                  .map((hit) => (
                    <Row key={hit.id} item={hit} onPick={palette.pick} />
                  ))}
              </CommandGroup>
            )}
          </>
        )}
        {asked && (
          <CommandGroup>
            <AskRow question={term} />
          </CommandGroup>
        )}
      </CommandList>
      <Foot>
        <span>
          <span className="font-medium text-foreground">Tip</span> Start with{" "}
          {Object.entries(PREFIXES).map(([key, scope], index) => (
            <Fragment key={key}>
              {index > 0 && " "}
              <Kbd>{key}</Kbd> {scope.name}
            </Fragment>
          ))}{" "}
          to narrow.
        </span>
      </Foot>
    </Command>
  );
}

// ---------------------------------------------------------------- tabs by kind (n8n, HighLevel)

type KindTab = { id: string; label: string; kinds: Kind[] };

const KIND_TABS: KindTab[] = [
  { id: "all", label: "All", kinds: [] },
  { id: "blocks", label: "Blocks", kinds: ["place", "block"] },
  { id: "pages", label: "Pages", kinds: ["page"] },
  { id: "records", label: "Records", kinds: ["record", "elsewhere"] },
  { id: "actions", label: "Actions", kinds: ["create", "action", "workspace"] },
];
const ASK_PROMPTS = [
  DATA_PROMPT,
  "Which deals went quiet this month?",
  "What changed since yesterday?",
];

function Tabbed() {
  const { workspace } = useWorkspace();
  const entries = useEntries();
  const palette = usePalette();
  const { query } = palette;
  const [at, setAt] = useState("all");
  const tabs = palette.asking ? [...KIND_TABS, { id: "ask", label: "Ask", kinds: [] }] : KIND_TABS;
  const term = query.trim();
  const all = find(entries, term);
  const inTab = (candidate: KindTab) => all.filter((hit) => candidate.kinds.includes(hit.kind));
  const current = tabs.find((candidate) => candidate.id === at) ?? (tabs[0] as KindTab);
  const hits =
    at === "all"
      ? term
        ? all.filter((hit) => hit.kind !== "recent" && hit.kind !== "needs")
        : all.filter((hit) => ["recent", "needs", "place", "block", "action"].includes(hit.kind))
      : at === "ask"
        ? []
        : inTab(current);
  const turn = (back: boolean) => {
    const index = tabs.findIndex((candidate) => candidate.id === at);
    const next = tabs[(index + (back ? tabs.length - 1 : 1)) % tabs.length];
    if (next) setAt(next.id);
  };
  const grouped: [string, Kind[]][] = [
    ["Where you were", ["recent"]],
    ["Needs you", ["needs"]],
    ["Blocks", ["place", "block"]],
    ["Pages", ["page"]],
    ["Records", ["record", "elsewhere"]],
    ["Actions", ["create", "action", "workspace"]],
  ];
  return (
    <Command
      shouldFilter={false}
      loop
      value={palette.active}
      onValueChange={palette.setActive}
      onKeyDown={palette.keys(hits, turn)}
    >
      <CommandInput
        value={query}
        onValueChange={palette.setQuery}
        placeholder={`Search ${workspace.name}`}
      />
      <div role="tablist" aria-label="Kind of result" className="flex gap-0.5 px-1 pt-2 pb-1">
        {tabs.map((candidate) => {
          const count = candidate.kinds.length > 0 && term ? inTab(candidate).length : null;
          return (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              aria-selected={candidate.id === at}
              // Keep the caret in the field.
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => setAt(candidate.id)}
              className={cn(
                "inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-[13px] text-muted-foreground outline-none hover:text-foreground",
                candidate.id === at && "bg-muted font-medium text-foreground",
              )}
            >
              {candidate.id === "ask" && <Bot className="size-3.5" />}
              {candidate.label}
              {count !== null && <span className="text-xs tabular-nums opacity-70">{count}</span>}
            </button>
          );
        })}
      </div>
      <CommandList className="h-[min(52vh,22rem)] max-h-none border-t">
        {at === "ask" ? (
          <CommandGroup heading={term ? `Ask ${AGENT.name}` : "Try asking"}>
            {term ? (
              <CommandItem value="ask" onSelect={() => askAgent(term)}>
                <Bot />
                <span className="truncate">{term}</span>
                <Right>
                  <Kbd>↵</Kbd>
                </Right>
              </CommandItem>
            ) : (
              ASK_PROMPTS.map((prompt) => (
                <CommandItem key={prompt} value={prompt} onSelect={() => askAgent(prompt)}>
                  <Bot />
                  <span className="truncate">{prompt}</span>
                  <Right />
                </CommandItem>
              ))
            )}
          </CommandGroup>
        ) : (
          <>
            <CommandEmpty>{NOTHING}</CommandEmpty>
            {at === "all"
              ? grouped.map(([heading, kinds]) => {
                  const rows = hits.filter((hit) => kinds.includes(hit.kind));
                  if (rows.length === 0) return null;
                  return (
                    <CommandGroup key={heading} heading={heading}>
                      {rows.slice(0, term ? 6 : 20).map((hit) => (
                        <Row key={hit.id} item={hit} onPick={palette.pick} />
                      ))}
                    </CommandGroup>
                  );
                })
              : hits.length > 0 && (
                  <CommandGroup>
                    {hits.map((hit) => (
                      <Row key={hit.id} item={hit} onPick={palette.pick} />
                    ))}
                  </CommandGroup>
                )}
          </>
        )}
      </CommandList>
      <Foot className="-mx-1 -mb-1">
        <Key keys="↑↓">Move</Key>
        <Key keys="Tab">Change kind</Key>
        <Key keys="↵">Open</Key>
        <Key keys="⌘↵">New tab</Key>
      </Foot>
    </Command>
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
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        on && "border-foreground/25 bg-muted text-foreground",
      )}
    >
      {children}
    </button>
  );
}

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

const FOUND: Kind[] = ["place", "block", "page", "record", "elsewhere"];

function Previewed() {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const entries = useEntries();
  const palette = usePalette(takeSearchSeed);
  const { query } = palette;
  const [only, setOnly] = useState<"all" | "records" | "pages">("all");
  const [titleOnly, setTitleOnly] = useState(false);
  const [within, setWithin] = useState("any");
  const [pane, setPane] = useState(true);
  const term = query.trim();
  const kinds: Kind[] =
    only === "records"
      ? ["record", "elsewhere"]
      : only === "pages"
        ? ["place", "block", "page"]
        : FOUND;
  const pool = entries.filter(
    (candidate) =>
      kinds.includes(candidate.kind) && (within === "any" || candidate.block?.id === within),
  );
  const filtered = only !== "all" || within !== "any";
  const hits = term || filtered ? find(pool, term, titleOnly) : [];
  const recents = entries.filter((candidate) => candidate.kind === "recent");
  const earlier = entries.filter((candidate) => candidate.kind === "record").slice(0, 5);
  const shown = term || filtered ? hits : [...recents, ...earlier];
  const selected = shown.find((candidate) => candidate.id === palette.active);
  const asked = palette.asking && term !== "";
  const inBlock = blocks.find((block) => block.id === within);

  const line = (item: Entry) => (
    <CommandItem
      key={item.id}
      value={item.id}
      onSelect={() => palette.pick(item)}
      className="items-start py-2"
    >
      <span className="mt-0.5 flex shrink-0">{item.icon}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate">
          <Marked text={item.title} query={term} />
        </span>
        <span className="truncate text-xs text-muted-foreground">
          {[
            item.kind === "recent" ? item.label : item.scope,
            item.kind === "recent" ? item.note : item.label,
            item.record
              ? `Updated ${item.record.updated.toLowerCase()}`
              : item.kind === "recent"
                ? item.scope
                : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </span>
      <Right />
    </CommandItem>
  );

  return (
    <Command
      shouldFilter={false}
      loop
      value={palette.active}
      onValueChange={palette.setActive}
      onKeyDown={palette.keys(shown)}
      className="p-0"
    >
      <div className="flex items-center border-b pr-2">
        <BigField
          value={query}
          onValueChange={palette.setQuery}
          placeholder={
            palette.asking
              ? `Search or ask a question in ${workspace.name}`
              : `Search ${workspace.name}`
          }
          className="h-12 min-w-0 flex-1"
        />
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
      </div>
      <div className="flex items-center gap-1.5 overflow-x-auto border-b px-3 py-2 [scrollbar-width:none]">
        <ListFilter className="size-3.5 shrink-0 text-muted-foreground" />
        <Chip
          on={only === "records"}
          onClick={() => setOnly(only === "records" ? "all" : "records")}
        >
          Records
        </Chip>
        <Chip on={only === "pages"} onClick={() => setOnly(only === "pages" ? "all" : "pages")}>
          Pages
        </Chip>
        <span className="mx-0.5 h-4 w-px shrink-0 bg-border" />
        <Chip on={titleOnly} onClick={() => setTitleOnly((value) => !value)}>
          Title only
        </Chip>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <button
                type="button"
                className={cn(
                  "inline-flex h-6 shrink-0 items-center gap-1 rounded-full border px-2 text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                  inBlock && "border-foreground/25 bg-muted text-foreground",
                )}
              >
                In {inBlock ? inBlock.name : "any block"}
              </button>
            }
          />
          <DropdownMenuContent align="start" className="min-w-44">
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
      <div className="flex h-[min(58vh,26rem)] min-h-0">
        <CommandList className="h-full max-h-none min-w-0 flex-1 p-1">
          {!asked && <CommandEmpty>{NOTHING}</CommandEmpty>}
          {term || filtered ? (
            hits.length > 0 && (
              <CommandGroup heading={`Results (${hits.length})`}>{hits.map(line)}</CommandGroup>
            )
          ) : (
            <>
              <CommandGroup heading="Today">{recents.map(line)}</CommandGroup>
              <CommandGroup heading="Earlier this week">{earlier.map(line)}</CommandGroup>
            </>
          )}
          {asked && (
            <CommandGroup heading="Ask">
              <AskRow question={term} />
            </CommandGroup>
          )}
        </CommandList>
        {pane && (
          <aside className="hidden w-[19rem] shrink-0 flex-col border-l bg-muted/30 md:flex">
            <PreviewPane item={selected} />
          </aside>
        )}
      </div>
      <Foot>
        <Key keys="↑↓">Select</Key>
        <Key keys="↵">Open</Key>
        <Key keys="⌘↵">Open in new tab</Key>
      </Foot>
    </Command>
  );
}

// ---------------------------------------------------------------- commands for what is open (Linear)

const STAGES = [
  "Lead",
  "Qualified",
  "Pilot proposed",
  "Proposal",
  "Negotiation",
  "Customer",
  "Lost",
];
const unsaved = (what: string) =>
  toast(what, { description: "The prototype does not save this.", id: "command" });

/** What ⌘K would act on: the open record, else the page, else Home or Inbox. */
function useTarget(): { name: string; heading: string; icon: ReactNode; commands: Entry[] } {
  const place = usePlace();
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const peek = useProto((s) => s.peek);
  const at = useProto((s) => s.at);

  return useMemo(() => {
    const command = (id: string, name: string, icon: ReactNode, run: () => void, step?: Step) =>
      entry({
        id: `on:${id}`,
        kind: "action",
        title: name,
        label: "Command",
        icon,
        run,
        ...(step ? { step } : {}),
      });
    const ref = peek ?? (place.kind === "block" ? place.record : undefined);
    const record = ref ? findRecord(workspace.id, ref) : undefined;
    const block = place.kind === "block" ? blocks.find((b) => b.id === place.block) : undefined;
    const sectionId = place.kind === "block" ? place.section : undefined;

    if (record) {
      const owner = blocks.find((b) => b.id === record.block);
      const commands = [
        command("stage", "Change stage…", <Signal />, () => {}, {
          title: "Change stage",
          options: STAGES.map((stage) => ({
            label: stage,
            ...(stage === record.status ? { note: "Current" } : {}),
            run: () => unsaved(`${record.title} moved to ${stage}`),
          })),
        }),
        command("assign", "Assign to…", <UserRound />, () => {}, {
          title: "Assign to",
          options: PEOPLE.map((person) => ({
            label: person.name,
            note: person.role,
            run: () => unsaved(`${record.title} assigned to ${person.name}`),
          })),
        }),
        command("page", "Open as a page", <ExternalLink />, () =>
          openRecord(record.ref, { force: "page" }),
        ),
        command("link", "Copy link", <Link2 />, () => toast("Link copied", { id: "command" })),
      ];
      return {
        name: record.title,
        heading: "This record",
        icon: owner ? <BlockIcon block={owner} /> : <Search />,
        commands,
      };
    }
    if (block) {
      const section = block.sections.find((s) => s.id === sectionId) ?? block.sections[0];
      const commands = [
        ...createsOf(block.id).map((thing) =>
          command(`new-${thing}`, `New ${thing.toLowerCase()}`, <Plus />, () =>
            stops(`New ${thing.toLowerCase()}`),
          ),
        ),
        command("tab", "Open in a new tab", <ExternalLink />, () => go(at, { newTab: true })),
        command("link", "Copy link to this page", <Link2 />, () =>
          toast("Link copied", { id: "command" }),
        ),
        command("settings", `${block.name} settings`, <Settings />, () =>
          openSettings("workspace/blocks"),
        ),
      ];
      return {
        name: section ? `${block.name} › ${section.name}` : block.name,
        heading: "This page",
        icon: <BlockIcon block={block} />,
        commands,
      };
    }
    if (place.kind === "inbox") {
      return {
        name: "Inbox",
        heading: "This page",
        icon: <Inbox />,
        commands: [
          command("read", "Mark everything as read", <CheckCheck />, () =>
            unsaved("Inbox marked as read"),
          ),
        ],
      };
    }
    return { name: "Home", heading: "This page", icon: <Home />, commands: [] };
  }, [at, blocks, peek, place, workspace.id]);
}

function Contextual() {
  const { workspace } = useWorkspace();
  const entries = useEntries();
  const target = useTarget();
  const palette = usePalette();
  const { query } = palette;
  const [step, setStep] = useState<Step | null>(null);
  const term = query.trim();

  const switching = entry({
    id: "on:switch",
    kind: "action",
    title: "Switch workspace…",
    label: "Command",
    icon: <WorkspaceAvatar workspace={workspace} size="xs" />,
    run: () => {},
    step: {
      title: "Switch workspace",
      options: WORKSPACES.map((other, index) => ({
        label: other.name,
        note: other.id === workspace.id ? "You are here" : `⌃${index + 1}`,
        icon: <WorkspaceAvatar workspace={other} size="xs" />,
        run: () => switchWorkspace(other.id),
      })),
    },
  });
  const going = entries.filter(
    (candidate) =>
      candidate.kind === "place" ||
      candidate.kind === "block" ||
      (term && candidate.kind === "page"),
  );
  const doing = [
    switching,
    ...entries.filter(
      (candidate) => candidate.kind === "action" || (term && candidate.kind === "create"),
    ),
  ];
  const groups: [string, Entry[]][] = [
    [target.heading, find(target.commands, term)],
    ["Go to", find(going, term).slice(0, term ? 8 : 40)],
    ["Workspace", find(doing, term)],
  ];
  const visible = step ? [] : groups.flatMap(([, rows]) => rows);
  const choose = (chosen: Entry) => {
    if (chosen.step) {
      setStep(chosen.step);
      palette.setQuery("");
      return;
    }
    palette.pick(chosen);
  };
  const options = step
    ? step.options.filter((option) => option.label.toLowerCase().includes(term.toLowerCase()))
    : [];

  return (
    <Command
      shouldFilter={false}
      loop
      value={palette.active}
      onValueChange={palette.setActive}
      onKeyDown={(event) => {
        if (step && event.key === "Backspace" && query === "") {
          event.preventDefault();
          setStep(null);
          return;
        }
        if (!step && event.key === "/" && query === "") {
          event.preventDefault();
          openSearch();
          return;
        }
        palette.keys(visible)(event);
      }}
    >
      <div className="flex items-center gap-1.5 px-2 pt-2 pb-1.5 text-xs">
        <span className="inline-flex max-w-full items-center gap-1.5 rounded-md bg-muted px-2 py-1 font-medium [&_svg]:size-3.5">
          {target.icon}
          <span className="truncate">{target.name}</span>
        </span>
        {step && (
          <>
            <span className="text-muted-foreground">›</span>
            <span className="rounded-md bg-muted px-2 py-1 font-medium">{step.title}</span>
          </>
        )}
      </div>
      <CommandInput
        value={query}
        onValueChange={palette.setQuery}
        placeholder={step ? `${step.title}…` : "Type a command"}
      />
      <CommandList className="max-h-[min(56vh,25rem)]">
        {step ? (
          <>
            <CommandEmpty>Nothing matches.</CommandEmpty>
            <CommandGroup>
              {options.map((option, index) => (
                <CommandItem
                  key={option.label}
                  value={`step:${option.label}`}
                  onSelect={() => {
                    closeOverlay();
                    option.run();
                  }}
                >
                  {option.icon}
                  <span className="truncate">{option.label}</span>
                  <Right>
                    {option.note}
                    {index < 9 && <Kbd>{index + 1}</Kbd>}
                  </Right>
                </CommandItem>
              ))}
            </CommandGroup>
          </>
        ) : (
          <>
            {groups.map(([heading, rows]) =>
              rows.length === 0 ? null : (
                <CommandGroup key={heading} heading={heading}>
                  {rows.map((row) => (
                    <Row key={row.id} item={row} onPick={choose} />
                  ))}
                </CommandGroup>
              ),
            )}
            {term && (
              <CommandGroup heading="Search">
                <CommandItem value="search" onSelect={() => openSearch(term)}>
                  <Search />
                  <span className="shrink-0">Search {workspace.name} for</span>
                  <span className="truncate text-muted-foreground">“{term}”</span>
                  <Right />
                </CommandItem>
                {palette.asking && <AskRow question={term} />}
              </CommandGroup>
            )}
          </>
        )}
      </CommandList>
      <Foot className="-mx-1 -mb-1">
        <Key keys="↵">Run</Key>
        {step ? <Key keys="⌫">Back</Key> : <Key keys="/">Search records</Key>}
      </Foot>
    </Command>
  );
}

// ---------------------------------------------------------------- the dialog

const FORMS: Record<string, { body: () => ReactNode; width: string }> = {
  mixed: { body: () => <Mixed />, width: "sm:max-w-xl" },
  switcher: { body: () => <Switcher />, width: "top-1/4 sm:max-w-2xl" },
  tabs: { body: () => <Tabbed />, width: "top-1/5 sm:max-w-2xl" },
  preview: { body: () => <Previewed />, width: "top-[14%] sm:max-w-4xl" },
  context: { body: () => <Contextual />, width: "sm:max-w-xl" },
};

/** ⌘K. In the Linear form, `/` and the search button open the search window instead. */
export function CommandPalette() {
  const overlay = useProto((s) => s.overlay);
  const chosen = useTweak("palette");
  const open = overlay === "palette" || overlay === "search";
  const form =
    FORMS[overlay === "search" ? "preview" : chosen] ?? (FORMS.mixed as (typeof FORMS)[string]);
  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) closeOverlay();
      }}
      title="Search and commands"
      description="Go to a block, find a record, switch workspace or run a command."
      className={form.width}
    >
      {form.body()}
    </CommandDialog>
  );
}

// ---------------------------------------------------------------- quick create (HighLevel, HubSpot)

/** A button beside search that creates a record without opening its block first. */
export function QuickCreate({ className }: { className?: string }) {
  const blocks = useBlocks().filter((block) => createsOf(block.id).length > 0);
  if (blocks.length === 0) return null;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label="Quick create" className={className}>
            <Zap />
          </Button>
        }
      />
      <DropdownMenuContent align="end" className="max-h-[70vh] min-w-52">
        {blocks.slice(0, 4).map((block, index) => (
          <Fragment key={block.id}>
            {index > 0 && <DropdownMenuSeparator />}
            <DropdownMenuGroup>
              <DropdownMenuLabel>{block.name}</DropdownMenuLabel>
              {createsOf(block.id).map((thing) => (
                <DropdownMenuItem key={thing} onClick={() => stops(`New ${thing.toLowerCase()}`)}>
                  <Plus />
                  {thing}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
