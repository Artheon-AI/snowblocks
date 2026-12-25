// PROTOTYPE ONLY. The parts and states sections of the design page. Each example is the real
// component or the real class, in the states it has.
import {
  BookOpen,
  CalendarClock,
  ChevronDown,
  CircleAlert,
  Contact,
  ListChecks,
  Plus,
  Send,
  Telescope,
  Trash2,
  X,
} from "lucide-react";
import { type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Meter, SearchField, SectionEmpty, Status } from "../blocks/kit";
import { APPS } from "../apps";
import { AppIcon } from "../shared/identity";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";
import { Input } from "../ui/input";
import { Kbd } from "../ui/kbd";
import { Skeleton } from "../ui/skeleton";
import { Switch } from "../ui/switch";
import { Group, Section, Stage } from "./parts";
import {
  DialogExample,
  InboxExample,
  MenuExample,
  SearchExample,
  SettingsExample,
  WindowExample,
} from "./windows";

function Line({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-center gap-2", className)}>{children}</div>;
}

// ---------------------------------------------------------------- block tiles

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

function LogoExample() {
  return (
    <Stage className="flex flex-col gap-4">
      {(["rail", "xs"] as const).map((size) => (
        <ul key={size} className="flex flex-wrap gap-2">
          {APPS.map((app) => (
            <li key={app.id} title={app.name}>
              <AppIcon app={app} size={size} />
            </li>
          ))}
        </ul>
      ))}
    </Stage>
  );
}

export function Components() {
  return (
    <Section
      id="parts"
      title="Parts"
      lead="The parts every screen is built from. Each one is the component the prototype uses, so hover, press and tab through them here."
    >
      <Group
        title="The window"
        note="Tabs stand in the title bar and line up with nothing under them. Home, the block's name and the page header stand on one line. Table rows run to the edge of the sheet, and the first column is the name."
      >
        <WindowExample />
      </Group>

      <Group title="Block tiles">
        <RailExample />
      </Group>

      <Group
        title="App logos"
        note="An external app keeps its own logo, in full colour on a white plate in both themes. Each is sized by its own weight, so they look equal. A corner is cut for the mark: an arrow for everyone’s, a person for one only you see."
      >
        <LogoExample />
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

      <Group title="Menu" note="Its rows are as high as those of a list.">
        <MenuExample />
      </Group>

      <Group
        title="Search"
        note="One line a result: what it is, a quieter note, and where it lives."
      >
        <SearchExample />
      </Group>

      <Group title="Dialog" note="The main action is last, in ink.">
        <DialogExample />
      </Group>

      <Group
        title="Settings"
        note="A setting has its control under the text. A switch, a button or a state stays at the end of the line."
      >
        <SettingsExample />
      </Group>

      <Group
        title="Inbox"
        note="An orange dot marks what is unread. What needs you comes first, in medium weight."
      >
        <InboxExample />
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
          <div
            className="flex flex-1 flex-col gap-(--space-3) p-(--space-5)"
            aria-busy="true"
            aria-label="Loading"
          >
            <Skeleton className="h-5 w-32" />
            <Skeleton className="h-4 w-52" />
            <div className="mt-2 flex flex-col gap-(--space-2)">
              <Skeleton className="h-(--ctl) w-full" />
              <Skeleton className="h-(--ctl) w-full" />
              <Skeleton className="h-(--ctl) w-4/5" />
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
