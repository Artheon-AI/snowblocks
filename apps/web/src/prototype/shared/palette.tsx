// PROTOTYPE ONLY. ⌘K: one window that searches the workspace and runs commands. Filters, results
// and a preview pane beside the list; typing also lists commands. Opened in the CRM it starts with
// the CRM alone, Backspace on the empty field widens it, and Tab lists what can be done to a record.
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
  crmCommands,
  crmDrafts,
  deedsFor,
  markOf,
  newNamed,
  touchedBy,
  wordsOf,
} from "../blocks/crm/connect/search";
import { RecordMark } from "../blocks/crm/marks";
import { recordIn, useCrm } from "../blocks/crm/model";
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
  parseAt,
  switchWorkspace,
  takeSearchSeed,
  useAdministrator,
  useBlocks,
  useManages,
  usePlace,
  useWorkspace,
  type HelpPage,
} from "../nav";
import { jump, RECENTS } from "../pages/home-data";
import { START_NAME } from "../pages/start-model";
import { create, CREATE_KEYS, createsOf } from "../shells/rail-model";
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

type Kind =
  | "place"
  | "block"
  | "page"
  | "record"
  | "task"
  | "note"
  | "mail"
  | "view"
  | "elsewhere"
  | "workspace"
  | "action"
  | "create";

export type Entry = {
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
  /** The keys that do the same without this window. */
  keys?: string[];
  run: (newTab?: boolean) => void;
  record?: RecordItem;
  block?: Block;
  section?: string;
};

/** `more` can be found and is not shown, such as an address. */
type Draft = Omit<Entry, "text"> & { more?: string };

const entry = ({ more = "", ...draft }: Draft): Entry => ({
  ...draft,
  text: `${draft.title} ${draft.note ?? ""} ${draft.about ?? ""} ${draft.label} ${more}`.toLowerCase(),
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
  const crm = useCrm();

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
          label: section.under === "Lists" ? "List" : "Page",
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
          icon: markOf(crm, record.ref) ?? <BlockIcon block={block} />,
          block,
          record,
          more: wordsOf(crm, record.ref),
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
    const ours = blockOf("crm");
    if (ours) for (const draft of crmDrafts(crm)) add({ ...draft, block: ours });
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
        // The CRM has a command of its own for it.
        if (block.id === "crm" && thing === "Import") continue;
        add({
          id: `create:${block.id}/${thing}`,
          kind: "create",
          title: `New ${thing.toLowerCase()}`,
          note: block.name,
          label: "Command",
          about: `Start one in ${block.name}`,
          icon: <Plus />,
          block,
          ...(block.id === "crm" && CREATE_KEYS[thing] ? { keys: [CREATE_KEYS[thing]] } : {}),
          run: () => create(block.id, thing),
        });
      }
    }
    if (ours) for (const draft of crmCommands(manages)) add({ ...draft, block: ours });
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
  }, [blocks, workspace.id, instance.id, manages, administrator, desktop, crm]);
}

/** Entries that match every word of the query, best first. An empty query matches everything. */
function find(entries: Entry[], query: string): Entry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const first = words[0];
  if (first === undefined) return entries;
  const scored: [Entry, number][] = [];
  for (const candidate of entries) {
    const name = candidate.title.toLowerCase();
    if (!words.every((word) => candidate.text.includes(word))) continue;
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
  children,
}: {
  autoFocus?: boolean;
  value: string;
  onValueChange: (value: string) => void;
  placeholder: string;
  className?: string;
  /** Stands before what is typed, such as where the search looks. */
  children?: ReactNode;
}) {
  return (
    <div className={cn("flex items-center gap-3 px-(--space-4)", className)}>
      <Search className="size-4 shrink-0 text-icon" />
      {children}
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
        <p className="text-pretty whitespace-pre-line text-text-2">
          {record
            ? record.subtitle
            : item.kind === "page"
              ? `A page in ${item.note ?? ""}`
              : item.kind === "mail" || item.kind === "note" || item.kind === "task"
                ? [item.note, item.about].filter(Boolean).join("\n\n")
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

const FOUND: Kind[] = [
  "place",
  "block",
  "page",
  "record",
  "task",
  "note",
  "mail",
  "view",
  "elsewhere",
  "workspace",
];
const COMMANDS: Kind[] = ["create", "action"];
/** More than this many rows nobody reads, and typing gets slow. */
const MOST = 60;

type Filter = { id: string; name: string; fits: (item: Entry) => boolean };
const kinds =
  (...of: Kind[]) =>
  ({ kind }: Entry) =>
    of.includes(kind);
const EVERYWHERE: Filter[] = [
  { id: "all", name: "All", fits: kinds(...FOUND) },
  { id: "records", name: "Records", fits: kinds("record", "elsewhere") },
  { id: "pages", name: "Pages", fits: kinds("place", "block", "page", "view") },
];
const ofType = (type: string) => (item: Entry) =>
  item.kind === "record" && item.record?.type === type;
const IN_CRM: Filter[] = [
  { id: "all", name: "All", fits: kinds(...FOUND) },
  { id: "company", name: "Companies", fits: ofType("company") },
  { id: "contact", name: "Contacts", fits: ofType("contact") },
  { id: "deal", name: "Deals", fits: ofType("deal") },
  { id: "task", name: "Tasks", fits: kinds("task") },
  { id: "note", name: "Notes", fits: kinds("note") },
  { id: "mail", name: "Emails", fits: kinds("mail") },
  { id: "pages", name: "Lists and views", fits: kinds("page", "view") },
];

/** The records somebody opened since the app started, the last one first. */
const visited: { ws: string; ref: string }[] = [];
store.subscribe(() => {
  const { ws, peek, at } = store.get();
  const place = parseAt(at);
  const ref = peek ?? (place.kind === "block" ? place.record : undefined);
  if (!ref || (visited[0]?.ref === ref && visited[0].ws === ws)) return;
  const before = visited.findIndex((one) => one.ref === ref && one.ws === ws);
  if (before !== -1) visited.splice(before, 1);
  visited.unshift({ ws, ref });
  visited.length = Math.min(visited.length, 8);
});

function Previewed() {
  const { workspace } = useWorkspace();
  const blocks = useBlocks();
  const entries = useEntries();
  const crm = useCrm();
  const look = useTweak("crmSearch");
  const place = usePlace();
  const [query, setQuery] = useState(takeSearchSeed);
  const [active, setActive] = useState("");
  const [only, setOnly] = useState("all");
  // Whoever is in the CRM looks for something in the CRM, until they say otherwise.
  const start = place.kind === "block" && place.block === "crm" ? "crm" : "any";
  const [within, setWithinOnly] = useState(start);
  const [pane, setPane] = useState(true);
  /** The record whose actions stand in place of the results. */
  const [acting, setActing] = useState<string | null>(null);
  const setWithin = (next: string) => {
    setWithinOnly(next);
    setOnly("all");
    document.querySelector<HTMLInputElement>("[data-find-field] input")?.focus();
  };
  const term = query.trim();
  const inBlock = blocks.find((block) => block.id === within);
  const inCrm = within === "crm" && inBlock !== undefined;
  const filters = inCrm ? IN_CRM : EVERYWHERE;
  const filter = filters.find((one) => one.id === only) ?? (filters[0] as Filter);
  const here = (candidate: Entry) => within === "any" || candidate.block?.id === within;
  const filtered = only !== "all" || (within !== "any" && !inCrm);
  const searching = term !== "" || filtered;
  const all = searching
    ? find(
        entries.filter((one) => here(one) && filter.fits(one)),
        term,
      )
    : [];
  const hits = all.slice(0, MOST);
  // Commands are neither records nor pages, so those filters hide them.
  const asked =
    only === "all" && (term || inCrm)
      ? find(
          entries.filter((one) => here(one) && COMMANDS.includes(one.kind)),
          term,
        )
      : [];
  // Before anything is typed: what was open last, then everything except records, of which there
  // are too many, and what a block can create.
  const recents = useMemo((): Entry[] => {
    const seen = visited
      .filter((one) => one.ws === workspace.id)
      .flatMap(({ ref }) => entries.find((one) => one.id === `record:${ref}`) ?? []);
    const usual = (RECENTS[workspace.id] ?? []).flatMap((recent): Entry[] => {
      const block = blocks.find((candidate) => candidate.id === recent.block);
      if (!block) return [];
      const { jump: to } = recent;
      const ref = to.to === "record" ? to.ref : to.to === "place" ? to.peek : undefined;
      const record = ref ? findRecord(workspace.id, ref) : undefined;
      if (seen.some((one) => one.record?.ref === ref && ref)) return [];
      return [
        {
          id: `recent:${recent.block}/${recent.title}`,
          kind: record ? "record" : "page",
          title: recent.title,
          note: block.name,
          label: record ? title(record.type) : "Page",
          icon: (ref && markOf(crm, ref)) ||
            (block.id === "crm" && to.to === "place" && (
              <PageIcon id={to.at.split("/")[2] ?? ""} />
            )) || <BlockIcon block={block} />,
          block,
          ...(record ? { record } : {}),
          text: "",
          run: () => jump(to),
        },
      ];
    });
    const known = new Set([...seen, ...usual].map((one) => one.record?.ref));
    // What you changed last in the CRM, as long as little was opened.
    const touched = touchedBy(crm, "Mara Voss")
      .filter((ref) => !known.has(ref))
      .flatMap((ref) => entries.find((one) => one.id === `record:${ref}`) ?? []);
    return [...seen, ...usual, ...touched.slice(0, Math.max(0, 5 - seen.length))];
  }, [entries, blocks, workspace.id, crm]).filter(here);
  const others = entries.filter(
    (candidate) =>
      here(candidate) &&
      !["record", "elsewhere", "create", "page", "task", "note", "mail", "view"].includes(
        candidate.kind,
      ) &&
      !(candidate.kind === "action" && candidate.block),
  );
  // Whoever types "new deal" wants the command more than a deal about something new.
  const first = asked.some((one) => one.title.toLowerCase().startsWith(term.toLowerCase()));
  // A name nobody has yet can become a record at once.
  const named =
    term.length > 1 && only === "all" && hits.length === 0 && asked.length === 0
      ? newNamed(term).flatMap((draft) => {
          const block = blocks.find((one) => one.id === "crm");
          return block ? [entry({ ...draft, block })] : [];
        })
      : [];
  const outside: Entry[] =
    inCrm && term
      ? [
          {
            id: "widen",
            kind: "action",
            title: `Search everywhere for “${term}”`,
            label: "",
            about: `All blocks of ${workspace.name}`,
            icon: <Search />,
            text: "",
            run: () => setWithin("any"),
          },
        ]
      : [];

  const target = acting ? recordIn(crm, acting) : undefined;
  const deeds = target
    ? deedsFor(crm, target).filter((deed) => deed.title.toLowerCase().includes(term.toLowerCase()))
    : [];
  const shown = [...recents, ...hits, ...others, ...asked];
  const highlighted = target ? undefined : shown.find((candidate) => candidate.id === active);
  const doable = recordIn(crm, highlighted?.record?.ref);
  const pick = (chosen: Entry, newTab = false) => {
    if (chosen.id === "widen") return chosen.run();
    closeOverlay();
    chosen.run(newTab);
  };
  const act = (ref: string | null) => {
    setActing(ref);
    setQuery("");
    setActive("");
  };

  // One line a row: what it is, a quieter note that tells it apart, and its kind at the edge.
  const line = (item: Entry) => (
    <CommandItem
      key={item.id}
      value={item.id}
      onSelect={() => pick(item)}
      className="h-(--result-h) gap-2.5 max-sm:h-11"
    >
      <span className="grid size-5 shrink-0 place-items-center text-icon">{item.icon}</span>
      <span className="min-w-0 truncate">
        <Marked text={item.title} query={term} />
      </span>
      {item.note && !(inCrm && item.note === "CRM") && (
        <span className="max-w-1/2 min-w-0 shrink-[2] truncate text-text-2">{item.note}</span>
      )}
      <Right className="max-sm:hidden">{item.keys ? <Keys keys={item.keys} /> : item.label}</Right>
    </CommandItem>
  );

  const chips = (
    <>
      {filters.map((one) => (
        <Chip key={one.id} on={filter.id === one.id} onClick={() => setOnly(one.id)}>
          {one.name}
        </Chip>
      ))}
    </>
  );
  const blockMenu = (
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
        <DropdownMenuRadioGroup value={within} onValueChange={(next) => setWithin(String(next))}>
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
  );

  return (
    <Command
      shouldFilter={false}
      loop
      value={active}
      onValueChange={setActive}
      onKeyDown={(event) => {
        const typed = event.target instanceof HTMLInputElement;
        // ⌘↵ opens the highlighted row in a new tab. Tab stays in the field.
        if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
          if (!highlighted) return;
          event.preventDefault();
          pick(highlighted, true);
        } else if (event.key === "Tab") {
          event.preventDefault();
          if (doable && !event.shiftKey) act(doable.ref);
        } else if (event.key === "Backspace" && typed && query === "") {
          // An empty field gives back what stands before it: the record, then the CRM.
          event.preventDefault();
          if (target) act(null);
          else if (within !== "any") setWithin("any");
        } else if (event.key === "Escape" && target) {
          event.preventDefault();
          event.stopPropagation();
          act(null);
        }
      }}
      className="p-0"
    >
      <div
        data-find-field
        className="flex h-(--find-h) shrink-0 items-center border-b pr-(--space-2)"
      >
        <BigField
          value={query}
          onValueChange={setQuery}
          placeholder={
            target
              ? "What do you want to do?"
              : inBlock
                ? look === "chip"
                  ? "Search"
                  : `Search ${inBlock.name}`
                : `Search ${workspace.name}`
          }
          className="h-full min-w-0 flex-1"
        >
          {target ? (
            <InField label={`Back from ${target.name}`} onClear={() => act(null)}>
              <RecordMark rec={target} size="xs" />
              {target.name}
            </InField>
          ) : (
            look === "chip" &&
            inBlock && (
              <InField
                label={`Search everywhere, not only ${inBlock.name}`}
                onClear={() => setWithin("any")}
              >
                <BlockIcon block={inBlock} />
                {inBlock.name}
              </InField>
            )
          )}
        </BigField>
        {look === "switch" && !target && start === "crm" && (
          <div
            role="radiogroup"
            aria-label="Search in"
            className="flex rounded-lg bg-(--wash) p-0.5"
          >
            {[
              ["crm", "CRM"],
              ["any", "Everywhere"],
            ].map(([id = "", name]) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={within === id}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => setWithin(id)}
                className="h-(--ctl-sm) rounded-md px-2.5 text-text-2 aria-checked:bg-panel aria-checked:font-medium aria-checked:text-foreground aria-checked:shadow-(--sh-card)"
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Show preview"
          aria-pressed={pane}
          onClick={() => setPane((value) => !value)}
          className="ml-1 text-icon max-sm:hidden"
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
      {look === "line" && !target && (
        // Where it looks, and there what for. It is always in view, also before anything is typed.
        <div className="flex h-(--strip-h) shrink-0 items-center gap-0.5 overflow-x-auto border-b px-(--space-3) no-scrollbar">
          {blocks.some((block) => block.id === "crm") && (
            <Chip on={inCrm} onClick={() => setWithin("crm")}>
              CRM
            </Chip>
          )}
          <Chip on={within === "any"} onClick={() => setWithin("any")}>
            Everywhere
          </Chip>
          <span aria-hidden className="mx-1.5 h-4 w-px shrink-0 bg-hair-2" />
          {filters.map((one) => (
            <Chip key={one.id} on={filter.id === one.id} onClick={() => setOnly(one.id)}>
              {one.name}
            </Chip>
          ))}
          {!inCrm && blockMenu}
        </div>
      )}
      <div className="flex h-[min(56dvh,24rem)] min-h-0 max-sm:h-auto max-sm:flex-1">
        <div className="flex min-w-0 flex-1 flex-col">
          {/* Filters wait until there is something to filter. */}
          {look !== "line" && searching && !target && (
            <div className="flex shrink-0 items-center gap-0.5 overflow-x-auto px-2 pt-(--space-2) no-scrollbar">
              {chips}
              {!inCrm && blockMenu}
            </div>
          )}
          <CommandList className="h-full max-h-none min-w-0 flex-1 p-(--space-2)">
            {target ? (
              <>
                {deeds.length === 0 && <CommandEmpty>Nothing like that can be done</CommandEmpty>}
                <CommandGroup>
                  {deeds.map((deed) => (
                    <CommandItem
                      key={deed.id}
                      value={deed.id}
                      onSelect={() => {
                        closeOverlay();
                        deed.run();
                      }}
                      className="h-(--result-h) gap-2.5 max-sm:h-11"
                    >
                      <span className="grid size-5 shrink-0 place-items-center text-icon">
                        {deed.icon}
                      </span>
                      <span className="min-w-0 truncate">{deed.title}</span>
                      <Right>{deed.keys && <Keys keys={deed.keys} />}</Right>
                    </CommandItem>
                  ))}
                </CommandGroup>
              </>
            ) : searching ? (
              <>
                {hits.length === 0 && asked.length === 0 && (
                  <p role="status" className="px-2 py-(--space-3) text-text-2">
                    {inBlock ? `Nothing in ${inBlock.name}` : "Nothing"}
                    {term && ` for “${term}”`}
                  </p>
                )}
                {!first && hits.length > 0 && <CommandGroup>{hits.map(line)}</CommandGroup>}
                {asked.length > 0 && (
                  <CommandGroup heading="Commands">{asked.map(line)}</CommandGroup>
                )}
                {first && hits.length > 0 && <CommandGroup>{hits.map(line)}</CommandGroup>}
                {all.length > MOST && (
                  <p className="px-2 py-(--space-2) text-xs text-text-2">
                    {all.length - MOST} more. Type to narrow them down.
                  </p>
                )}
                {(outside.length > 0 || named.length > 0) && (
                  <CommandGroup>
                    {named.map(line)}
                    {outside.map(line)}
                  </CommandGroup>
                )}
              </>
            ) : (
              <>
                {recents.length > 0 && (
                  <CommandGroup heading="Recent">{recents.map(line)}</CommandGroup>
                )}
                {inCrm ? (
                  <CommandGroup heading="Commands">{asked.map(line)}</CommandGroup>
                ) : (
                  <CommandGroup heading={recents.length > 0 ? "Everything else" : undefined}>
                    {others.map(line)}
                  </CommandGroup>
                )}
              </>
            )}
          </CommandList>
        </div>
        {pane && (highlighted ?? target) && (
          <aside
            aria-label="Preview"
            className="flex w-80 max-w-[42%] shrink-0 flex-col border-l bg-(--wash) max-sm:hidden"
          >
            {highlighted ? (
              <PreviewPane item={highlighted} />
            ) : (
              entries
                .filter((one) => one.id === `record:${acting ?? ""}`)
                .map((one) => <PreviewPane key={one.id} item={one} />)
            )}
          </aside>
        )}
      </div>
      <Foot>
        <Key keys={["↑", "↓"]}>Select</Key>
        <Key keys={["↵"]}>{target ? "Do it" : "Open"}</Key>
        {highlighted && ["place", "block", "page"].includes(highlighted.kind) && (
          <Key keys={["⌘", "↵"]}>New tab</Key>
        )}
        {doable && <Key keys={["Tab"]}>Actions</Key>}
        {(target ?? inBlock) && query === "" && (
          <Key keys={["⌫"]}>{target ? "Back" : "Search everywhere"}</Key>
        )}
      </Foot>
    </Command>
  );
}

/** Something that stands in the field before what is typed, and can be taken away. */
function InField({
  label,
  onClear,
  children,
}: {
  label: string;
  onClear: () => void;
  children: ReactNode;
}) {
  return (
    <span className="-mr-1 flex h-7 max-w-56 shrink-0 items-center gap-1.5 rounded-lg border border-hair-2 bg-card pl-2 text-sm font-medium shadow-(--sh-card)">
      <span className="flex min-w-0 items-center gap-1.5 truncate">{children}</span>
      <button
        type="button"
        aria-label={label}
        title={label}
        onMouseDown={(event) => event.preventDefault()}
        onClick={onClear}
        className="grid h-full w-6 shrink-0 place-items-center rounded-r-lg text-icon hover:text-foreground"
      >
        <X className="size-3" />
      </button>
    </span>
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
