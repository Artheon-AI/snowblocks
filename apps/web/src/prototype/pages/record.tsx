// PROTOTYPE ONLY. One record, drawn by Snowblocks whichever block it lives in.
// "peek" is the side panel (and the bottom sheet on a phone), "modal" sits in a dialog, "page"
// fills the content area under the frame's own header.
// The record names its workspace, groups its links by block, and shows when the person's own
// agent changed it. There is no chat: handing a record to the agent means copying a reference.
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  Bot,
  ChevronRight,
  Copy,
  FlaskConical,
  Maximize2,
  PanelRight,
  RefreshCw,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { AGENT, CATALOGUE, findRecord, type Block, type RecordItem } from "../data";
import {
  closePeek,
  openBlock,
  openRecord,
  openSettings,
  peekStep,
  setOpenIn,
  simulateAgentEdit,
  useAgentTouched,
  useBlocks,
  useDevice,
  useInbox,
  useOpenIn,
  usePlace,
  useWorkspace,
  type OpenIn,
} from "../nav";
import { ActorAvatar, BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "../ui/popover";
import { Separator } from "../ui/separator";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import {
  agentChange,
  agentEvent,
  agentReference,
  eventsFor,
  notesFor,
  typeLabel,
  type RecordEvent,
} from "./record-data";

type Mode = "peek" | "page" | "modal";

export default function RecordView({
  recordRef,
  mode,
  pinned = false,
}: {
  recordRef: string;
  mode: Mode;
  /** The surrounding pane always shows a record, so there is nothing to close. */
  pinned?: boolean;
}) {
  const ws = useProto((s) => s.ws);
  const { workspace } = useWorkspace();
  const record = findRecord(ws, recordRef);
  if (!record) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>This record is not in {workspace.name}</EmptyTitle>
          <EmptyDescription>
            It may belong to another workspace, or it was removed.
          </EmptyDescription>
        </EmptyHeader>
        {mode !== "page" && (
          <EmptyContent>
            <Button variant="outline" onClick={closePeek}>
              Close
            </Button>
          </EmptyContent>
        )}
      </Empty>
    );
  }
  return <RecordBody key={`${ws}/${record.ref}`} record={record} mode={mode} pinned={pinned} />;
}

// ---------------------------------------------------------------- what a record knows

type LinkGroup = {
  id: string;
  /** The block, whether or not this workspace has it. */
  block: Block | undefined;
  installed: boolean;
  /** The connection that supplies these records has expired. */
  expired: boolean;
  records: RecordItem[];
};

function useRecord(record: RecordItem) {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const { items } = useInbox();
  const place = usePlace();
  const touched = useAgentTouched(record.ref);

  const find = (id: string) => blocks.find((block) => block.id === id);
  const known = (id: string) => find(id) ?? CATALOGUE.find((block) => block.id === id);
  // Reconnecting from the Inbox brings the data back for the rest of the session.
  const expired = (block: Block | undefined) =>
    block?.external?.status === "expired" &&
    !items.some((item) => item.kind === "connection" && item.block === block.id && item.resolved);

  const block = find(record.block);
  const groups: LinkGroup[] = [];
  for (const ref of record.links) {
    const linked = findRecord(record.ws, ref);
    if (!linked) continue;
    const existing = groups.find((group) => group.id === linked.block);
    if (existing) existing.records.push(linked);
    else {
      const linkedBlock = known(linked.block);
      groups.push({
        id: linked.block,
        block: linkedBlock,
        installed: find(linked.block) !== undefined,
        expired: expired(linkedBlock),
        records: [linked],
      });
    }
  }
  // The record's own block first, apps outside Snowblocks last.
  const rank = (group: LinkGroup) =>
    group.id === record.block ? 0 : group.block?.kind === "external" ? 2 : 1;
  groups.sort((a, b) => rank(a) - rank(b));

  const change = touched ? agentChange(record) : null;
  const events: RecordEvent[] = [
    ...(change ? [agentEvent(change.label)] : []),
    ...eventsFor(record),
  ];

  return {
    workspace,
    block,
    shownBlock: block ?? known(record.block),
    expired: expired(block),
    sameBlock: place.kind === "block" && place.block === record.block,
    groups,
    linkCount: groups.reduce((sum, group) => sum + group.records.length, 0),
    change,
    events,
  };
}

type Context = ReturnType<typeof useRecord>;

// ---------------------------------------------------------------- layouts

function RecordBody({ record, mode, pinned }: { record: RecordItem; mode: Mode; pinned: boolean }) {
  const context = useRecord(record);
  const phone = useDevice() === "phone";
  if (mode === "page") return <PageLayout record={record} context={context} />;

  const bar = (
    <div className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-3">
      {!pinned && <PeekHistory />}
      {context.shownBlock && <BlockIcon block={context.shownBlock} variant="tile" size="sm" />}
      <p className="min-w-0 truncate text-[13px]">
        <span className="font-medium">{context.shownBlock?.name ?? record.block}</span>
        <span className="text-muted-foreground"> · {typeLabel(record.type)}</span>
      </p>
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <OpenButton record={record} context={context} />
        {!pinned && !phone && context.block && context.block.kind !== "external" && <OpenInMenu />}
        {!pinned && (
          <Button variant="ghost" size="icon-sm" aria-label="Close" onClick={closePeek}>
            <X />
          </Button>
        )}
      </div>
    </div>
  );

  if (mode === "modal") {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {bar}
        <div className="flex min-h-0 flex-1">
          <div className="flex min-w-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
            <Heading record={record} context={context} />
            <StaleNotice context={context} />
            <Summary record={record} />
            <Related context={context} />
            <History context={context} />
          </div>
          <aside className="w-80 shrink-0 overflow-y-auto border-l bg-muted/30 px-5 py-5">
            <Fields record={record} context={context} title="Details" />
          </aside>
        </div>
      </div>
    );
  }

  return (
    // On a phone the peek is a bottom sheet that sizes to its content, so it sets its own height.
    <div className={cn("flex flex-col", phone ? "h-[88dvh] flex-none" : "min-h-0 flex-1")}>
      {bar}
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
        <Heading record={record} context={context} />
        <StaleNotice context={context} />
        <Fields record={record} context={context} title="Details" />
        <Related context={context} />
        <History context={context} />
      </div>
    </div>
  );
}

function PageLayout({ record, context }: { record: RecordItem; context: Context }) {
  const [tab, setTab] = useState("overview");
  return (
    <div className="@container flex flex-1 flex-col">
      <div className="flex flex-1 flex-col @3xl:flex-row">
        <div className="min-w-0 flex-1 px-6 py-6 @3xl:px-10 @3xl:py-8">
          <div className="mx-auto flex max-w-3xl flex-col gap-6">
            <Heading record={record} context={context} large />
            <StaleNotice context={context} />
            <Tabs value={tab} onValueChange={(next) => setTab(String(next))} className="gap-5">
              <div className="border-b">
                <TabsList variant="line" className="h-9 gap-4 p-0">
                  <TabsTrigger value="overview" className="flex-none px-0 text-[13px]">
                    Overview
                  </TabsTrigger>
                  <TabsTrigger value="activity" className="flex-none px-0 text-[13px]">
                    Activity
                    <TabCount>{context.events.length}</TabCount>
                  </TabsTrigger>
                  <TabsTrigger value="related" className="flex-none px-0 text-[13px]">
                    Related
                    <TabCount>{context.linkCount}</TabCount>
                  </TabsTrigger>
                </TabsList>
              </div>
              <TabsContent value="overview" className="flex flex-col gap-7">
                <Summary record={record} />
                <Related context={context} limit={2} onMore={() => setTab("related")} />
                <History context={context} limit={3} onMore={() => setTab("activity")} />
              </TabsContent>
              <TabsContent value="activity">
                <History context={context} bare />
              </TabsContent>
              <TabsContent value="related">
                {context.groups.length > 0 ? (
                  <Related context={context} bare />
                ) : (
                  <p className="text-[13px] text-muted-foreground">
                    Nothing is linked to this record yet.
                  </p>
                )}
              </TabsContent>
            </Tabs>
          </div>
        </div>
        <aside className="shrink-0 border-t px-6 py-6 @3xl:w-80 @3xl:border-t-0 @3xl:border-l @3xl:py-8">
          <Fields record={record} context={context} title="Details" />
        </aside>
      </div>
    </div>
  );
}

function TabCount({ children }: { children: ReactNode }) {
  return <span className="text-xs font-normal text-muted-foreground tabular-nums">{children}</span>;
}

function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{children}</h3>
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

function MoreLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-xs text-muted-foreground underline-offset-3 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

// ---------------------------------------------------------------- heading and actions

function Heading({
  record,
  context,
  large = false,
}: {
  record: RecordItem;
  context: Context;
  large?: boolean;
}) {
  const { workspace } = context;
  return (
    <div className="flex flex-col gap-3.5">
      <div className="flex flex-col gap-1">
        <h2
          className={cn(
            "leading-snug font-semibold text-balance",
            large ? "text-2xl tracking-tight" : "text-lg",
          )}
        >
          {record.title}
        </h2>
        <p className={cn("text-muted-foreground", large ? "text-sm" : "text-[13px]")}>
          {record.subtitle}
        </p>
        {/* Two workspaces have a client called Halden, so the record says where it lives. */}
        <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
          <WorkspaceAvatar workspace={workspace} size="xs" />
          {workspace.name}
          {!context.block && context.shownBlock && (
            <span>· {context.shownBlock.name} is not in this workspace</span>
          )}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {large && <OpenButton record={record} context={context} page />}
        <HandOff record={record} />
      </div>
    </div>
  );
}

/** Back and Forward through the records seen in this peek. Shown once there is somewhere to go. */
function PeekHistory() {
  const back = useProto((s) => s.peekBack.length > 0);
  const ahead = useProto((s) => s.peekAhead.length > 0);
  const off = useTweak("history") === "off";
  if (off || (!back && !ahead)) return null;
  return (
    <div className="-ml-1 flex shrink-0 items-center">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Back to the previous record"
        disabled={!back}
        onClick={() => peekStep(-1)}
        className="text-muted-foreground"
      >
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        disabled={!ahead}
        onClick={() => peekStep(1)}
        className="text-muted-foreground"
      >
        <ArrowRight />
      </Button>
    </div>
  );
}

export const OPEN_IN: { value: OpenIn; label: string; hint: string; icon: LucideIcon }[] = [
  { value: "peek", label: "Side peek", hint: "Beside the list you came from", icon: PanelRight },
  { value: "modal", label: "Centre peek", hint: "In a window over the page", icon: AppWindow },
  { value: "page", label: "Full page", hint: "In place of the list", icon: Maximize2 },
];

/** The person's own choice of how records open. It sticks until they change it. */
function OpenInMenu() {
  const mode = useOpenIn();
  const Current = OPEN_IN.find((entry) => entry.value === mode)?.icon ?? PanelRight;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open records in"
            title="Open records in"
          />
        }
      >
        <Current />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Open records in</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={mode}
            onValueChange={(next) => setOpenIn(String(next) as OpenIn)}
          >
            {OPEN_IN.map(({ value, label, hint, icon: Icon }) => (
              <DropdownMenuRadioItem key={value} value={value} className="gap-2.5">
                <Icon />
                <span className="flex flex-col">
                  <span>{label}</span>
                  <span className="text-xs text-muted-foreground">{hint}</span>
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <p className="px-2 py-1.5 text-xs leading-snug text-muted-foreground">
          Records open this way from now on. You can also change it in Settings, under Preferences.
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** "Open in CRM", "Open in Stripe" (outside), or the full page when already in the block. */
function OpenButton({
  record,
  context,
  page = false,
}: {
  record: RecordItem;
  context: Context;
  page?: boolean;
}) {
  const { block } = context;
  if (!block) return null;
  if (block.kind === "external") {
    return (
      <Button variant={page ? "default" : "outline"} size="sm" onClick={() => openBlock(block)}>
        Open in {block.name}
        <OpensOutside className="text-current" />
      </Button>
    );
  }
  if (page) return null;
  if (context.sameBlock) {
    return (
      <Button variant="outline" size="sm" onClick={() => openRecord(record.ref, { force: "page" })}>
        <Maximize2 data-icon="inline-start" />
        Open as a page
      </Button>
    );
  }
  return (
    <Button variant="outline" size="sm" onClick={() => openRecord(record.ref, { force: "page" })}>
      Open in {block.name}
    </Button>
  );
}

function HandOff({ record }: { record: RecordItem }) {
  const [open, setOpen] = useState(false);
  const touched = useAgentTouched(record.ref);
  const reference = agentReference(record);
  const copy = () => {
    // The prototype runs in a frame, where the clipboard may be refused. The toast is the point.
    void navigator.clipboard?.writeText(reference).catch(() => undefined);
    toast("Reference copied");
  };
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next)}>
      <PopoverTrigger render={<Button variant="outline" size="sm" />}>
        <Bot data-icon="inline-start" />
        Hand to your agent
      </PopoverTrigger>
      <PopoverContent align="start" className="w-84 gap-3 p-3.5">
        <PopoverHeader className="gap-1">
          <PopoverTitle>Hand to your agent</PopoverTitle>
          <PopoverDescription className="text-[13px] leading-relaxed">
            {AGENT.name} can read and change this record through Snowblocks MCP. Paste the reference
            into your agent and say what you want done.
          </PopoverDescription>
        </PopoverHeader>
        <code className="block truncate rounded-md border bg-muted/50 px-2 py-1.5 font-mono text-xs select-all">
          {reference}
        </code>
        <Button size="sm" onClick={copy}>
          <Copy data-icon="inline-start" />
          Copy reference
        </Button>
        <Separator />
        <div className="flex flex-col gap-2">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <FlaskConical className="size-3.5 shrink-0" aria-hidden />
            Prototype control, not part of the product
          </p>
          <Button
            variant="outline"
            size="sm"
            className="border-dashed"
            disabled={touched}
            onClick={() => {
              simulateAgentEdit(record.ref);
              setOpen(false);
            }}
          >
            {touched ? "The agent changed this record" : "Simulate the agent changing this record"}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Shown on a record that lives in an external app whose connection has expired. */
function StaleNotice({ context }: { context: Context }) {
  const { block } = context;
  if (!block || !context.expired) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-[13px]">
      <TriangleAlert className="size-4 shrink-0 text-warning" aria-hidden />
      <p className="min-w-40 flex-1">
        The {block.name} connection expired. This is what Snowblocks last saw, yesterday at 18:20.
      </p>
      <Button variant="outline" size="sm" onClick={() => openSettings("workspace/connections")}>
        <RefreshCw data-icon="inline-start" />
        Reconnect
      </Button>
    </div>
  );
}

// ---------------------------------------------------------------- fields

function Fields({
  record,
  context,
  title,
}: {
  record: RecordItem;
  context: Context;
  title: string;
}) {
  const { change } = context;
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>{title}</SectionTitle>
      <dl className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 text-[13px]">
        {record.fields.map(([label, value], index) => {
          const changed = change?.index === index;
          return (
            <div
              key={label}
              className={cn(
                "col-span-2 grid grid-cols-subgrid py-1.5",
                changed && "-mx-2 rounded-lg bg-info/8 px-2",
              )}
            >
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="min-w-0">
                {change && changed ? (
                  <>
                    <span className="font-medium">{change.value}</span>
                    <span className="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
                      <ActorAvatar who={{ type: "agent", name: AGENT.name }} size="sm" />
                      <span className="pt-0.5 leading-snug">
                        Changed by {AGENT.name}, just now.{" "}
                        <button
                          type="button"
                          className="rounded-sm underline underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          See change
                        </button>
                      </span>
                    </span>
                  </>
                ) : (
                  value
                )}
              </dd>
            </div>
          );
        })}
        <div className="col-span-2 grid grid-cols-subgrid py-1.5">
          <dt className="text-muted-foreground">Updated</dt>
          <dd>{change ? "Just now" : record.updated}</dd>
        </div>
      </dl>
    </section>
  );
}

function Summary({ record }: { record: RecordItem }) {
  const notes = notesFor(record);
  if (notes.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <SectionTitle>Summary</SectionTitle>
      <div className="flex max-w-prose flex-col gap-2 text-sm leading-relaxed">
        {notes.map((note) => (
          <p key={note}>{note}</p>
        ))}
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- related, grouped by block

function Related({
  context,
  limit,
  onMore,
  bare = false,
}: {
  context: Context;
  /** Show only this many groups, with a way to the rest. */
  limit?: number;
  onMore?: () => void;
  bare?: boolean;
}) {
  const { groups } = context;
  if (groups.length === 0) return null;
  const shown = limit === undefined ? groups : groups.slice(0, limit);
  const hidden = groups.length - shown.length;
  return (
    <section className="flex flex-col gap-3">
      {!bare && (
        <SectionTitle
          action={
            hidden > 0 && onMore ? (
              <MoreLink onClick={onMore}>All {context.linkCount} related</MoreLink>
            ) : undefined
          }
        >
          Related
        </SectionTitle>
      )}
      {shown.map((group) => (
        <RelatedGroup key={group.id} group={group} />
      ))}
    </section>
  );
}

function RelatedGroup({ group }: { group: LinkGroup }) {
  const { block } = group;
  const external = block?.kind === "external";
  const name = block?.name ?? group.id;
  return (
    <div className="flex flex-col gap-0.5">
      <p className="flex items-center gap-2 text-[13px] font-medium">
        {block && (
          <BlockIcon block={block} {...(external ? {} : { className: "text-muted-foreground" })} />
        )}
        {external ? `From ${name}` : name}
        {external && <OpensOutside />}
        {!group.installed && (
          <span className="text-xs font-normal text-muted-foreground">not in this workspace</span>
        )}
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {group.records.length}
        </span>
      </p>
      {group.expired ? (
        <div className="ml-6 flex flex-wrap items-center gap-x-3 gap-y-2 py-1.5 text-[13px]">
          <p className="min-w-40 flex-1 text-muted-foreground">
            The {name} connection expired, so{" "}
            {group.records.length === 1 ? "1 record" : `${String(group.records.length)} records`}{" "}
            from {name} cannot be shown.
          </p>
          <Button variant="outline" size="sm" onClick={() => openSettings("workspace/connections")}>
            <RefreshCw data-icon="inline-start" />
            Reconnect
          </Button>
        </div>
      ) : (
        <ul className="flex flex-col">
          {group.records.map((linked) => (
            <li key={linked.ref}>
              <button
                type="button"
                onClick={() => openRecord(linked.ref)}
                className="group/link -mx-2 flex w-[calc(100%+1rem)] items-center gap-2 rounded-md py-1.5 pr-2 pl-8 text-left text-[13px] outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{linked.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {typeLabel(linked.type)} · {linked.subtitle}
                  </span>
                </span>
                {external ? (
                  <OpensOutside />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover/link:opacity-100" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- activity

function History({
  context,
  limit,
  onMore,
  bare = false,
}: {
  context: Context;
  limit?: number;
  onMore?: () => void;
  bare?: boolean;
}) {
  const events = limit === undefined ? context.events : context.events.slice(0, limit);
  const hidden = context.events.length - events.length;
  return (
    <section className="flex flex-col gap-2">
      {!bare && (
        <SectionTitle
          action={
            hidden > 0 && onMore ? <MoreLink onClick={onMore}>All activity</MoreLink> : undefined
          }
        >
          Activity
        </SectionTitle>
      )}
      <ol className="flex flex-col">
        {events.map((event) => (
          <li
            key={`${event.who.name}-${event.text}-${event.when}`}
            className="flex items-start gap-2.5 py-1.5 text-[13px]"
          >
            <ActorAvatar who={event.who} size="sm" />
            <p className="min-w-0 flex-1 leading-5">
              <span className="font-medium">{event.who.name}</span> {event.text}
            </p>
            <time className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
              {event.when}
            </time>
          </li>
        ))}
      </ol>
    </section>
  );
}
