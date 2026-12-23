// PROTOTYPE ONLY. The parts and states sections of the design page. Each example is the real
// component or the real class, in the states it has.
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Building2,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  Contact,
  Handshake,
  Home,
  ListChecks,
  Plus,
  Search,
  Send,
  Telescope,
  Trash2,
  Users,
  X,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import {
  DataTable,
  Meter,
  Num,
  Owner,
  Primary,
  Row,
  SearchField,
  SectionEmpty,
  Stack,
  Status,
  Th,
} from "../blocks/kit";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Skeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";
import { TableCell } from "../ui/table";
import { Group, Section, Stage } from "./parts";

function Line({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

// ---------------------------------------------------------------- tabs

const TABS = [
  { id: "home", label: "Home", icon: Home },
  { id: "prospects", label: "Prospects", icon: Telescope },
  { id: "sequences", label: "Sequences", icon: Send },
] as const;

/** The title bar over a slice of the rail and the sheet, built from the shell's own classes. */
function TabsExample() {
  const [open, setOpen] = useState<string>("prospects");
  return (
    <div className="overflow-hidden rounded-lg border border-hair bg-frame">
      <header className="flex h-(--bar-h) items-center gap-2 pr-(--inset) pl-(--bar-start)">
        <div
          aria-hidden
          className="flex shrink-0 items-center text-icon [&>span]:grid [&>span]:size-(--bar-item) [&>span]:place-items-center [&_svg]:size-4"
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
              aria-selected={open === id}
              onClick={() => setOpen(id)}
              className={cn(
                "tab flex max-w-44 min-w-20 flex-1 basis-44 items-center gap-2 rounded-lg pr-1 pl-2.5 text-sm outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&>svg]:size-4",
                open === id
                  ? "font-medium text-foreground"
                  : "text-text-2 hover:text-foreground [&>svg]:text-icon",
              )}
            >
              <Icon aria-hidden />
              <span className="truncate">{label}</span>
              {open === id && (
                <span className="ml-auto grid size-5 place-items-center">
                  <X aria-hidden className="size-3 text-icon" />
                </span>
              )}
            </button>
          ))}
        </div>
      </header>
      <div className="flex pr-(--inset)">
        <div aria-hidden className="flex w-(--rail-w) shrink-0 justify-center pt-(--rail-top)">
          <span className="grid size-(--rail-tile) place-items-center rounded-(--rail-r) bg-wash-press">
            <Home className="size-[1.125rem]" />
          </span>
        </div>
        <div className="flex h-16 min-w-0 flex-1 items-center rounded-(--r-panel) rounded-b-none border-b-0 surface-panel px-4 text-text-2">
          The tabs stand in the bar. Nothing on the sheet has to line up with them.
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- rail and list

const RAIL = [
  { c: "teal", icon: Telescope, label: "Leads", count: 0, on: false },
  { c: "violet", icon: Send, label: "Outreach", count: 1, on: false },
  { c: "blue", icon: Contact, label: "CRM", count: 0, on: true },
  { c: "green", icon: CalendarClock, label: "Booking", count: 0, on: false },
  { c: "amber", icon: BookOpen, label: "Knowledge", count: 12, on: false },
] as const;

function RailExample() {
  return (
    <Stage className="flex items-center gap-4">
      {RAIL.map(({ c, icon: Icon, label, count, on }) => (
        <button
          key={label}
          type="button"
          aria-label={label}
          data-c={c}
          data-on={on ? "" : undefined}
          className="tile tile-rail press relative grid size-(--rail-tile) place-items-center rounded-(--rail-r) outline-none [--icon-stroke:var(--rail-stroke)] focus-visible:outline-2 focus-visible:outline-offset-(--rail-focus) focus-visible:outline-ring focus-visible:outline-solid [&_svg]:size-(--rail-glyph)"
        >
          <Icon aria-hidden />
          {count > 0 && (
            <span className="absolute -right-1 -bottom-1 grid h-4 min-w-4 place-items-center rounded-full bg-acc-fill px-1 text-[10px] leading-none font-semibold text-on-acc tabular-nums ring-2 ring-frame">
              {count}
            </span>
          )}
        </button>
      ))}
      <p className="ml-2 max-w-[38ch] text-text-2">
        A block is a painted tile with a white glyph. The open block has a ring of ink. A count sits
        on the corner.
      </p>
    </Stage>
  );
}

/** A corner of the window in one look, whichever look the page itself is in. */
export function LookExample({ look }: { look: "default" | "compact" }) {
  return (
    <div
      data-look={look}
      className="h-80 overflow-hidden rounded-lg border border-hair bg-frame text-sm"
    >
      <div className="flex h-(--bar-h) items-center pl-(--bar-start) text-icon [&>span]:grid [&>span]:size-(--bar-item) [&>span]:place-items-center [&_svg]:size-4">
        <span>
          <ArrowLeft aria-hidden />
        </span>
        <span>
          <ArrowRight aria-hidden />
        </span>
        <span>
          <Search aria-hidden />
        </span>
      </div>
      <div className="flex h-full">
        <div
          aria-hidden
          className="flex w-(--rail-w) shrink-0 flex-col items-center gap-(--rail-gap) pt-(--rail-top)"
        >
          <span className="grid size-(--rail-tile) place-items-center rounded-(--rail-r) text-icon">
            <Home className="size-[1.125rem]" />
          </span>
          {RAIL.map(({ c, icon: Icon, label, on }) => (
            <span
              key={label}
              data-c={c}
              data-on={on ? "" : undefined}
              className="tile tile-rail grid size-(--rail-tile) shrink-0 place-items-center rounded-(--rail-r) [--icon-stroke:var(--rail-stroke)]"
            >
              <Icon className="size-(--rail-glyph)" />
            </span>
          ))}
        </div>
        <div className="flex min-w-0 flex-1 flex-col rounded-tl-(--r-panel) surface-panel">
          <div className="flex h-(--head-h) shrink-0 items-center border-b border-hair px-(--space-4) font-semibold">
            Companies
          </div>
          <div className="flex items-center gap-2 border-b border-hair px-(--space-4) py-(--space-2-5)">
            <SearchField placeholder="Search companies" />
            <Button size="sm">Add</Button>
          </div>
          <DataTable
            head={
              <>
                <Th>Company</Th>
                <Th>Stage</Th>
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
              </Row>
            ))}
          </DataTable>
        </div>
      </div>
    </div>
  );
}

const PAGES = [
  { label: "Companies", icon: Building2, count: 86 },
  { label: "People", icon: Users, count: 214 },
  { label: "Deals", icon: Handshake, count: 17 },
  { label: "Tasks", icon: ListChecks, count: 5 },
] as const;

function ListExample() {
  const [on, setOn] = useState<string>("Companies");
  return (
    <div className="w-60 rounded-(--r-panel) surface-panel p-2">
      {PAGES.map(({ label, icon: Icon, count }) => (
        <button
          key={label}
          type="button"
          aria-current={on === label ? "page" : undefined}
          onClick={() => setOn(label)}
          className={cn(
            "flex h-(--row-h) w-full items-center gap-2 rounded-lg px-2 text-left text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid [&>svg]:size-4 [&>svg]:text-icon",
            on === label &&
              "bg-(--wash-on) font-medium text-foreground hover:bg-(--wash-on) [&>svg]:text-foreground",
          )}
        >
          <Icon aria-hidden />
          {label}
          <span className="ml-auto pr-0.5 text-xs font-normal text-faint tabular-nums">
            {count}
          </span>
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- parts

const COMPANIES = [
  {
    name: "Halden Robotics",
    about: "Warehouse automation, Rotterdam",
    tone: "warning",
    stage: "Pilot proposed",
    owner: "Mara Voss",
    fit: 92,
    value: "€18,000",
  },
  {
    name: "Northgate Freight",
    about: "Regional haulage, Leeds",
    tone: "success",
    stage: "Customer",
    owner: "Jonas Reiter",
    fit: 78,
    value: "€9,600",
  },
  {
    name: "Kestrel Payments",
    about: "Fintech, Lisbon",
    tone: "info",
    stage: "Qualified",
    owner: "Mara Voss",
    fit: 64,
    value: "€7,200",
  },
  {
    name: "Marlow Studio",
    about: "Design agency, Bristol",
    tone: "danger",
    stage: "Lost",
    owner: "Jonas Reiter",
    fit: 41,
    value: "€0",
  },
] as const;

export function Components() {
  return (
    <Section
      id="parts"
      title="Parts"
      lead="The parts every screen is built from. Each one is the component the prototype uses, so hover, press and tab through them here."
    >
      <Group
        title="Tabs"
        note="Tabs stand in the title bar, after Back, Forward and search. The open tab is a chip of the sheet's surface. A tab at rest is an icon and a name, and takes the hover wash under the pointer."
      >
        <TabsExample />
      </Group>

      <Group title="Block tiles">
        <RailExample />
      </Group>

      <Group
        title="Buttons"
        note="One ink button per view for the main action. Outline for the rest, ghost inside toolbars and rows."
      >
        <div className="flex flex-col gap-3">
          <Line>
            <Button>
              <Plus data-icon="inline-start" />
              Add company
            </Button>
            <Button variant="outline">
              Stage
              <ChevronDown data-icon="inline-end" />
            </Button>
            <Button variant="secondary">Decline</Button>
            <Button variant="ghost">Skip</Button>
            <Button variant="destructive">
              <Trash2 data-icon="inline-start" />
              Remove
            </Button>
            <Button variant="link">Open in Outreach</Button>
            <Button disabled>Saving</Button>
          </Line>
          <Line>
            <Button size="lg">Large</Button>
            <Button>Default</Button>
            <Button size="sm">Small</Button>
            <Button size="xs">Extra small</Button>
            <Button variant="outline" size="icon" aria-label="Add">
              <Plus />
            </Button>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <X />
            </Button>
          </Line>
        </div>
      </Group>

      <Group
        title="Fields and switches"
        note="A field is a quiet fill with a hairline that darkens on focus. A checked box or switch takes the attention fill."
      >
        <div className="flex flex-col gap-3">
          <Line className="gap-3">
            <Input aria-label="Workspace name" placeholder="Workspace name" className="w-60" />
            <Input aria-label="Filled" defaultValue="Tidewater Labs" className="w-60" />
            <SearchField placeholder="Search companies" />
          </Line>
          <Line className="gap-5">
            <label className="flex items-center gap-2">
              <Checkbox defaultChecked />
              Send me a summary
            </label>
            <label className="flex items-center gap-2">
              <Checkbox />
              Include weekends
            </label>
            <label className="flex items-center gap-2">
              <Switch defaultChecked />
              Desktop notifications
            </label>
            <label className="flex items-center gap-2">
              <Switch />
              Reduce motion
            </label>
          </Line>
        </div>
      </Group>

      <Group
        title="Status, meters and badges"
        note="A status is a dot and plain words. A badge is for a kind, not a state."
      >
        <div className="flex flex-col gap-3">
          <Line className="gap-5">
            <Status tone="success">Replied</Status>
            <Status tone="warning">Waiting for you</Status>
            <Status tone="info">To review</Status>
            <Status tone="danger">Failed</Status>
            <Status tone="muted">Skipped</Status>
            <Meter value={86} label="86 Strong" tone="success" />
            <Meter value={41} label="41 Weak" tone="warning" />
          </Line>
          <Line>
            <Badge>Needs you</Badge>
            <Badge variant="secondary">Native</Badge>
            <Badge variant="outline">5 updates</Badge>
            <Badge variant="destructive">Expired</Badge>
            <Kbd>⌘K</Kbd>
            <Kbd>G</Kbd>
            <Kbd>H</Kbd>
          </Line>
        </div>
      </Group>

      <Group title="Page list and menu">
        <div className="flex flex-wrap items-start gap-6">
          <Stage className="p-3">
            <ListExample />
          </Stage>
          <div className="flex flex-col items-start gap-2">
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
            <p className="max-w-[34ch] text-text-2">
              Menu rows are the same height as list rows. A menu floats on the popover surface with
              corners of 7 pixels.
            </p>
          </div>
        </div>
      </Group>

      <Group
        title="Table"
        note="Ruled rows that run to the sheet's edge. The first column is the name, in medium weight."
      >
        <div className="overflow-hidden rounded-(--r-panel) surface-panel @container">
          <DataTable
            head={
              <>
                <Th>Company</Th>
                <Th>Stage</Th>
                <Th>Owner</Th>
                <Th>Fit</Th>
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
                <TableCell>
                  <Meter value={company.fit} label={String(company.fit)} />
                </TableCell>
                <TableCell className="text-right">
                  <Num>{company.value}</Num>
                </TableCell>
              </Row>
            ))}
          </DataTable>
        </div>
      </Group>
    </Section>
  );
}

// ---------------------------------------------------------------- states

function StateCard({
  title,
  rule,
  children,
}: {
  title: string;
  rule: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex h-64 flex-col overflow-hidden rounded-(--r-panel) surface-panel">
        {children}
      </div>
      <div>
        <h3 className="font-semibold">{title}</h3>
        <p className="text-text-2">{rule}</p>
      </div>
    </div>
  );
}

export function States() {
  return (
    <Section
      id="states"
      title="States"
      lead="Every screen that loads data has these three. They are drawn on the sheet, in the place the content will be."
    >
      <div className="grid grid-cols-3 gap-6">
        <StateCard
          title="Loading"
          rule="Draw the shape of what is coming. A slow sweep, still when motion is reduced. No spinner on a whole page."
        >
          <div className="flex flex-1 flex-col gap-3 p-5" aria-busy="true" aria-label="Loading">
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-52" />
            <div className="mt-2 flex flex-col gap-2">
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-full" />
              <Skeleton className="h-8 w-4/5" />
            </div>
          </div>
        </StateCard>
        <StateCard
          title="Empty"
          rule="Say what belongs here and offer the one action that starts it."
        >
          <SectionEmpty
            icon={<ListChecks />}
            title="No tasks yet"
            action={
              <Button size="sm">
                <Plus data-icon="inline-start" />
                Add a task
              </Button>
            }
          >
            Follow-ups for companies and deals appear here.
          </SectionEmpty>
        </StateCard>
        <StateCard
          title="Failed"
          rule="Say what went wrong and what to do, in plain words. Keep what already loaded on screen."
        >
          <Empty className="flex-1">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CircleAlert className="text-destructive" />
              </EmptyMedia>
              <EmptyTitle>Companies did not load</EmptyTitle>
              <EmptyDescription>
                The server did not answer. Nothing you changed is lost.
              </EmptyDescription>
            </EmptyHeader>
            <Button variant="outline" size="sm">
              Try again
            </Button>
          </Empty>
        </StateCard>
      </div>
    </Section>
  );
}
