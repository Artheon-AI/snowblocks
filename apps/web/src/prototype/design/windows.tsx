// PROTOTYPE ONLY. The larger parts on the design page: the window and what opens in it. Each one
// is built from the parts the shell itself uses, and nothing in them goes anywhere.
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  ChevronDown,
  Contact,
  FolderKanban,
  Handshake,
  Home,
  ListChecks,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  Telescope,
  Users,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

import {
  Count,
  DataTable,
  Filter,
  Num,
  Owner,
  Primary,
  Row,
  SearchField,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
} from "../blocks/kit";
import { INBOX } from "../data";
import { InboxRow, SectionTitle } from "../pages/inbox";
import {
  List,
  ListRow,
  Rows,
  Section as Card,
  Segmented,
  SettingRow,
} from "../pages/settings-parts";
import { PageHeader } from "../shared/content";
import { BigField, Foot, Key, Right } from "../shared/palette";
import { COUNT, HEADER, Line } from "../shells/rail-list";
import { Button } from "../ui/button";
import { Command, CommandGroup, CommandItem, CommandList } from "../ui/command";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DIALOG_SURFACE,
} from "../ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { Switch } from "../ui/switch";
import { TableCell } from "../ui/table";
import { Stage } from "./parts";

// ---------------------------------------------------------------- the window

const TABS = [
  { id: "home", label: "Home", icon: Home },
  { id: "companies", label: "Companies", icon: Building2 },
  { id: "sequences", label: "Sequences", icon: Send },
] as const;

const RAIL = [
  { c: "teal", icon: Telescope, on: false },
  { c: "violet", icon: Send, on: false },
  { c: "blue", icon: Contact, on: true },
  { c: "green", icon: FolderKanban, on: false },
] as const;

const PAGES = [
  { label: "Companies", icon: Building2, count: 86 },
  { label: "People", icon: Users, count: 214 },
  { label: "Deals", icon: Handshake, count: 17 },
  { label: "Tasks", icon: ListChecks, count: 5 },
] as const;

const COMPANIES = [
  {
    name: "Halden Robotics",
    about: "Warehouse automation, Rotterdam",
    tone: "warning",
    stage: "Pilot proposed",
    owner: "Mara Voss",
    value: "€18,000",
  },
  {
    name: "Northgate Freight",
    about: "Regional haulage, Leeds",
    tone: "success",
    stage: "Customer",
    owner: "Jonas Reiter",
    value: "€9,600",
  },
  {
    name: "Kestrel Payments",
    about: "Fintech, Lisbon",
    tone: "info",
    stage: "Qualified",
    owner: "Mara Voss",
    value: "€7,200",
  },
  {
    name: "Marlow Studio",
    about: "Design agency, Bristol",
    tone: "danger",
    stage: "Lost",
    owner: "Jonas Reiter",
    value: "€0",
  },
] as const;

/** The title bar, the rail, a page list and a page, as they stand in the shell. */
export function WindowExample() {
  const [tab, setTab] = useState<string>("companies");
  const [page, setPage] = useState<string>("Companies");
  return (
    <div className="overflow-hidden rounded-lg border border-hair bg-frame">
      <div className="flex h-(--bar-h) items-center gap-2 pr-(--inset) pl-(--bar-start)">
        <div
          aria-hidden
          className="flex shrink-0 items-center text-icon [&_svg]:size-4 [&>span]:grid [&>span]:size-(--bar-item) [&>span]:place-items-center"
        >
          <span>
            <ArrowLeft />
          </span>
          <span className="opacity-50">
            <ArrowRight />
          </span>
          <span>
            <Search />
          </span>
        </div>
        <div
          role="tablist"
          aria-label="Example tabs"
          className="flex h-(--bar-item) min-w-0 flex-1 items-stretch gap-0.5"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={cn(
                "tab flex max-w-44 min-w-20 flex-1 basis-44 items-center gap-2 rounded-lg pr-1 pl-2.5 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&>svg]:size-4",
                tab === id
                  ? "font-medium text-foreground"
                  : "text-text-2 hover:text-foreground [&>svg]:text-icon",
              )}
            >
              <Icon aria-hidden />
              <span className="truncate">{label}</span>
              {tab === id && (
                <span className="ml-auto grid size-5 place-items-center">
                  <X aria-hidden className="size-3 text-icon" />
                </span>
              )}
            </button>
          ))}
        </div>
      </div>
      <div className="flex pr-(--inset) pb-(--inset)">
        <div
          aria-hidden
          className="flex w-(--rail-w) shrink-0 flex-col items-center gap-(--rail-gap) pt-(--rail-top) [--icon-stroke:var(--rail-stroke)]"
        >
          <span className="grid size-(--rail-tile) place-items-center rounded-(--rail-r) text-icon">
            <Home className="size-[1.125rem]" />
          </span>
          {RAIL.map(({ c, icon: Icon, on }) => (
            <span
              key={c}
              data-c={c}
              data-on={on ? "" : undefined}
              className="tile tile-rail grid size-(--rail-tile) place-items-center rounded-(--rail-r)"
            >
              <Icon className="size-(--rail-glyph)" />
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 overflow-hidden rounded-(--r-panel) surface-panel">
          <div className="flex w-(--list-w) shrink-0 flex-col border-r border-hair">
            <div className="flex h-(--head-h) items-center justify-between border-b border-hair px-2">
              <button type="button" className={HEADER}>
                CRM
                <ChevronDown className="size-3.5 text-icon" />
              </button>
              <Button variant="ghost" size="icon-sm" aria-label="New">
                <Plus />
              </Button>
            </div>
            <div className="flex flex-col gap-px px-2 pt-(--space-2)">
              {PAGES.map(({ label, icon: Icon, count }) => (
                <Line
                  key={label}
                  icon={<Icon aria-hidden />}
                  label={label}
                  active={page === label}
                  onClick={() => setPage(label)}
                  end={<span className={COUNT}>{count}</span>}
                />
              ))}
            </div>
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            <PageHeader
              icon={<Contact aria-hidden className="size-4 text-icon" />}
              crumbs={["CRM"]}
              title="Companies"
            >
              <Button variant="ghost" size="icon-sm" aria-label="View">
                <SlidersHorizontal />
              </Button>
            </PageHeader>
            <Toolbar>
              <SearchField placeholder="Search companies" />
              <Filter label="Stage" value="Any" />
              <Spacer />
              <Count>86 companies</Count>
              <Button size="sm">
                <Plus data-icon="inline-start" />
                Add
              </Button>
            </Toolbar>
            <DataTable
              head={
                <>
                  <Th>Company</Th>
                  <Th>Stage</Th>
                  <Th>Owner</Th>
                  <Th className="text-right">Value</Th>
                </>
              }
            >
              {COMPANIES.map((company) => (
                <Row key={company.name}>
                  <TableCell>
                    <Stack title={<Primary>{company.name}</Primary>} sub={company.about} />
                  </TableCell>
                  <TableCell>
                    <Status tone={company.tone}>{company.stage}</Status>
                  </TableCell>
                  <TableCell>
                    <Owner name={company.owner} short />
                  </TableCell>
                  <TableCell className="text-right">
                    <Num>{company.value}</Num>
                  </TableCell>
                </Row>
              ))}
            </DataTable>
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- what opens over it

export function MenuExample() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button variant="outline">
            Open the menu
            <ChevronDown data-icon="inline-end" />
          </Button>
        }
      />
      <DropdownMenuContent align="start" className="w-52">
        <DropdownMenuItem>
          Open in a new tab
          <DropdownMenuShortcut>⌘↵</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem>Rename</DropdownMenuItem>
        <DropdownMenuItem>Move to</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive">Remove from workspace</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const RESULTS = [
  { icon: Building2, title: "Halden Robotics", note: "Warehouse automation", where: "CRM" },
  { icon: Handshake, title: "Halden Robotics, pilot", note: "Proposal sent", where: "CRM" },
  { icon: FolderKanban, title: "Halden pilot onboarding", note: "6 of 14 done", where: "Projects" },
  { icon: Users, title: "Ines Castell", note: "Head of Operations", where: "Leads" },
] as const;

export function SearchExample() {
  const [query, setQuery] = useState("");
  // The list scrolls its first selection into view, which would move this page. So nothing is
  // selected until it has drawn.
  const [active, setActive] = useState("none");
  useEffect(() => {
    const frame = requestAnimationFrame(() => setActive(RESULTS[0].title));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <Stage>
      <Command
        shouldFilter={false}
        value={active}
        onValueChange={setActive}
        className="mx-auto h-auto max-w-xl rounded-2xl! surface-pop p-0"
      >
        <BigField
          autoFocus={false}
          value={query}
          onValueChange={setQuery}
          placeholder="Search Tidewater Labs"
          className="h-(--find-h) border-b"
        />
        <CommandList className="p-1">
          <CommandGroup heading="Recent">
            {RESULTS.map(({ icon: Icon, title, note, where }) => (
              <CommandItem key={title} value={title} className="h-(--result-h) gap-2.5 rounded-lg!">
                <Icon aria-hidden className="text-muted-foreground" />
                <span className="shrink-0">{title}</span>
                <span className="min-w-0 truncate text-muted-foreground">{note}</span>
                <Right>{where}</Right>
              </CommandItem>
            ))}
          </CommandGroup>
        </CommandList>
        <Foot>
          <Key keys="↑↓">Select</Key>
          <Key keys="↵">Open</Key>
        </Foot>
      </Command>
    </Stage>
  );
}

export function DialogExample() {
  return (
    <Stage>
      {/* The title and the text need a dialog around them. This one is drawn in place. */}
      <Dialog>
        <div className={cn(DIALOG_SURFACE, "mx-auto max-w-md")}>
          <DialogHeader>
            <DialogTitle>Rename the workspace</DialogTitle>
            <DialogDescription>Everyone in it sees the new name.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="design-name">Name</FieldLabel>
              <Input id="design-name" defaultValue="Tidewater Labs" />
              <FieldDescription>Links to it stay the same.</FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline">Cancel</Button>
            <Button>Rename</Button>
          </DialogFooter>
        </div>
      </Dialog>
    </Stage>
  );
}

// ---------------------------------------------------------------- settings and the inbox

export function SettingsExample() {
  return (
    <div className="grid grid-cols-2 items-start gap-(--space-4)">
      <Card title="Appearance">
        <Rows>
          <SettingRow label="Start page" description="What you see when you open Snowblocks.">
            <Segmented
              label="Start page"
              options={[
                { value: "home", label: "Home" },
                { value: "last", label: "Where I left off" },
              ]}
            />
          </SettingRow>
          <SettingRow
            inline
            id="design-motion"
            label="Reduce motion"
            description="Skip transitions when panels open."
          >
            <Switch id="design-motion" />
          </SettingRow>
        </Rows>
      </Card>
      <Card title="Health" description="Checked a minute ago.">
        <List>
          <ListRow inline title="Database" description="Answers in 4 ms.">
            <Status tone="success">Healthy</Status>
          </ListRow>
          <ListRow inline title="Background work" description="Nothing is waiting.">
            <Status tone="success">Healthy</Status>
          </ListRow>
          <ListRow inline title="Outgoing email" description="Could not reach the mail server.">
            <Status tone="danger">Failed</Status>
          </ListRow>
        </List>
      </Card>
    </div>
  );
}

const ITEMS = INBOX.filter((item) => item.ws === "labs");

export function InboxExample() {
  const [open, setOpen] = useState(ITEMS[0]?.id);
  const rows = (items: typeof ITEMS) => (
    <ul className="flex flex-col gap-px px-1.5">
      {items.map((item) => (
        <li key={item.id}>
          <InboxRow item={item} selected={item.id === open} onSelect={() => setOpen(item.id)} />
        </li>
      ))}
    </ul>
  );
  return (
    <div className="w-[23rem] rounded-(--r-panel) surface-panel pb-(--space-3)">
      <SectionTitle>
        <span className="text-foreground">Needs you</span>
      </SectionTitle>
      {rows(ITEMS.filter((item) => item.needsYou).slice(0, 2))}
      <SectionTitle>Today</SectionTitle>
      {rows(ITEMS.filter((item) => !item.needsYou && item.day === "Today").slice(0, 3))}
    </div>
  );
}
