// PROTOTYPE ONLY. What the "Queue first" shell draws beside the queue while the person is still
// in it: the start of the day, one queue row, queue zero and the context pane.
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  CircleCheck,
  LayoutGrid,
  ListChecks,
  Server,
  Undo2,
} from "lucide-react";
import { lazy, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord, type Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openRecord,
  openSection,
  useBlocks,
  useWorkspace,
} from "../nav";
import { Guard } from "../shared/content";
import { ActorAvatar, BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { Kbd } from "../ui/kbd";
import { Tooltip, TooltipContent, TooltipTrigger } from "../ui/tooltip";
import { KIND_NAME, waitsForYou, type Queue, type QueueRow } from "./queue-model";

const InboxDetail = lazy(() =>
  import("../pages/inbox").then((module) => ({ default: module.InboxDetail })),
);
const RecordView = lazy(() => import("../pages/record"));

// ---------------------------------------------------------------- shared pieces

/** Where a row comes from: the person who wrote it, else its block. */
export function SourceMark({ row, className }: { row: QueueRow; className?: string }) {
  if (row.source === "inbox" && row.item.from.type === "person") {
    return (
      <ActorAvatar who={row.item.from} size="sm" className={cn("size-6 text-[10px]", className)} />
    );
  }
  if (row.block) {
    return <BlockIcon block={row.block} variant="tile" size="sm" className={cn(className)} />;
  }
  return (
    <span
      aria-hidden
      className={cn(
        "grid size-6 shrink-0 place-items-center rounded-md border bg-background text-muted-foreground",
        className,
      )}
    >
      <Server className="size-3.5" />
    </span>
  );
}

/** The block a row leads into: the block of its record, else the block it came from. */
export function destinationOf(row: QueueRow, ws: string, blocks: Block[]): Block | undefined {
  const record = row.record ? findRecord(ws, row.record) : undefined;
  return blocks.find((block) => block.id === record?.block) ?? row.block;
}

/** Leave the queue for the place a row is about. */
export function openRow(row: QueueRow, ws: string): void {
  if (row.source === "resume") {
    go(row.item.at, { peek: row.item.peek ?? null });
    return;
  }
  if (row.record && findRecord(ws, row.record)) {
    openRecord(row.record, { force: "go" });
    return;
  }
  if (row.block) openBlock(row.block);
}

function startsIn(age: number): string {
  const minutes = Math.abs(age);
  const span =
    minutes < 60
      ? `${String(minutes)} min`
      : `${String(Math.floor(minutes / 60))} h ${String(minutes % 60)} min`;
  return age < 0 ? `in ${span}` : `${span} ago`;
}

function kindOf(row: QueueRow): string {
  if (row.source === "agenda") return "On today's agenda";
  if (row.source === "resume") return "Left open";
  return KIND_NAME[row.item.kind];
}

// ---------------------------------------------------------------- one row

/**
 * The selected queue row. The bar on top holds what belongs to the queue (where you are in it,
 * the next one, done); the article under it is the Inbox item, drawn by the Inbox page, or a
 * short account of a meeting or of work left open.
 */
export function RowView({
  row,
  position,
  total,
  onStep,
  onDone,
  onBack,
  trailing,
}: {
  row: QueueRow;
  position: number;
  total: number;
  onStep: (step: number) => void;
  onDone: () => void;
  /** Phone only: the way back to the list. */
  onBack?: () => void;
  /** Phone only: drawn at the end of the header. */
  trailing?: ReactNode;
}) {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const target = destinationOf(row, ws, blocks);
  const record = row.record ? findRecord(ws, row.record) : undefined;
  // The Inbox page already offers "Open in ..." for an item about a record in a native block.
  const offersOpen =
    row.source === "inbox" &&
    record !== undefined &&
    blocks.some((block) => block.id === record.block && block.kind !== "external");

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3">
        {onBack && (
          <Button variant="ghost" size="icon-sm" aria-label="Back to the queue" onClick={onBack}>
            <ArrowLeft />
          </Button>
        )}
        <div className="flex min-w-0 items-center gap-2 text-sm">
          {!onBack && <SourceMark row={row} />}
          <span className="truncate text-muted-foreground">{row.block?.name ?? "Snowblocks"}</span>
          <span aria-hidden className="text-border">
            /
          </span>
          <h1 className="truncate font-medium">{kindOf(row)}</h1>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-1">
          {!onBack && (
            <>
              <span className="px-1 text-xs text-muted-foreground tabular-nums">
                {position} of {total}
              </span>
              <StepButton label="Previous" keys="K" onClick={() => onStep(-1)}>
                <ChevronUp />
              </StepButton>
              <StepButton label="Next" keys="J" onClick={() => onStep(1)}>
                <ChevronDown />
              </StepButton>
            </>
          )}
          {!waitsForYou(row) && (
            <Tooltip>
              <TooltipTrigger
                render={
                  <Button variant="ghost" size="sm" onClick={onDone}>
                    <Check data-icon="inline-start" />
                    Done
                  </Button>
                }
              />
              <TooltipContent>
                Take it out of the queue <Kbd>E</Kbd>
              </TooltipContent>
            </Tooltip>
          )}
          {row.source === "inbox" && target && !offersOpen && (
            <Button variant="outline" size="sm" onClick={() => openRow(row, ws)}>
              Open {target.name}
              {target.kind === "external" ? (
                <OpensOutside className="text-current" />
              ) : (
                <ArrowRight data-icon="inline-end" />
              )}
            </Button>
          )}
          {trailing}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {row.source === "inbox" ? (
          <Guard name={`queue-item-${row.item.id}`}>
            <InboxDetail itemId={row.item.id} className="mx-auto w-full max-w-3xl" />
          </Guard>
        ) : (
          <article className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-6 py-5">
            <header className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2.5">
                <SourceMark row={row} className="size-7" />
                <div className="min-w-40 flex-1">
                  <p className="truncate text-[13px] font-medium">
                    {row.block?.name ?? "Snowblocks"}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {row.source === "agenda"
                      ? `Today at ${row.when}, ${startsIn(row.age)}`
                      : `You were here ${row.when.toLowerCase()}`}
                  </p>
                </div>
                {target && (
                  <Button size="sm" className="shrink-0" onClick={() => openRow(row, ws)}>
                    {row.source === "resume" ? "Continue" : "Open"} in {target.name}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                )}
              </div>
              <h2 className="text-lg leading-snug font-semibold text-balance">{row.title}</h2>
            </header>
            <dl className="grid grid-cols-[4.5rem_1fr] gap-x-4 gap-y-2 text-[13px]">
              {row.source === "resume" && (
                <>
                  <dt className="text-muted-foreground">Where</dt>
                  <dd>{row.item.where}</dd>
                  <dt className="text-muted-foreground">State</dt>
                  <dd>{row.item.note}</dd>
                </>
              )}
              {record && (
                <>
                  <dt className="text-muted-foreground">About</dt>
                  <dd className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                    <button
                      type="button"
                      onClick={() => openRecord(record.ref, { force: "peek" })}
                      className="rounded-sm font-medium underline decoration-border underline-offset-4 outline-none hover:decoration-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      {record.title}
                    </button>
                    <span className="text-muted-foreground">{record.subtitle}</span>
                  </dd>
                </>
              )}
            </dl>
          </article>
        )}
      </div>
    </div>
  );
}

function StepButton({
  label,
  keys,
  onClick,
  children,
}: {
  label: string;
  keys: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button variant="ghost" size="icon-sm" aria-label={label} onClick={onClick}>
            {children}
          </Button>
        }
      />
      <TooltipContent>
        {label} <Kbd>{keys}</Kbd>
      </TooltipContent>
    </Tooltip>
  );
}

// ---------------------------------------------------------------- start of day

const plural = (count: number, one: string, many: string) =>
  `${String(count)} ${count === 1 ? one : many}`;

export function StartOfDay({
  queue,
  onSelect,
}: {
  queue: Queue;
  onSelect: (row: QueueRow) => void;
}) {
  const { workspace } = useWorkspace();
  const first = queue.rows[0];
  const meeting = queue.rows
    .filter((row) => row.source === "agenda" && row.age < 0)
    .sort((a, b) => b.age - a.age)[0];
  const leftOff = queue.rows.find((row) => row.source === "resume");
  const glance = [
    ...(first && first !== meeting && first !== leftOff
      ? [{ label: queue.needs > 0 ? "First up" : "Newest", row: first }]
      : []),
    ...(meeting ? [{ label: "Next meeting", row: meeting }] : []),
    ...(leftOff ? [{ label: "Left open", row: leftOff }] : []),
  ];
  const waiting =
    queue.needs > 0
      ? `${plural(queue.needs, "thing needs", "things need")} you in ${workspace.name}`
      : `Nothing needs you in ${workspace.name}`;
  const also = [
    ...(queue.unread > 0 ? [plural(queue.unread, "unread update", "unread updates")] : []),
    ...(meeting ? [`next meeting at ${meeting.when}`] : []),
  ];

  return (
    <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto bg-background p-8">
      <div className="flex w-full max-w-md flex-col gap-6">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight text-balance">{waiting}</h1>
          <p className="text-muted-foreground">
            {also.length > 0
              ? `${also.join(", ").replace(/^./, (letter) => letter.toUpperCase())}.`
              : `${plural(queue.rows.length, "row", "rows")} in the queue.`}
          </p>
        </div>

        <ul className="flex flex-col divide-y rounded-xl border">
          {glance.map(({ label, row }) => (
            <li key={row.key}>
              <button
                type="button"
                onClick={() => onSelect(row)}
                className="flex w-full items-center gap-3 px-3 py-2.5 text-left outline-none first:rounded-t-xl last:rounded-b-xl hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="w-24 shrink-0 text-xs text-muted-foreground">{label}</span>
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{row.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{row.detail}</span>
                </span>
                <span className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {row.when}
                </span>
              </button>
            </li>
          ))}
        </ul>

        {first && (
          <div className="flex items-center gap-3">
            <Button onClick={() => onSelect(first)}>
              Start with the first one
              <ArrowRight data-icon="inline-end" />
            </Button>
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <Kbd>J</Kbd>
              <Kbd>K</Kbd>
              move through the queue
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- queue zero

export function QueueZero({
  firstVisit,
  cleared,
  onRestore,
  className,
}: {
  /** The workspace has no blocks yet, so nothing can ask for the person. */
  firstVisit: boolean;
  cleared: number;
  onRestore: () => void;
  className?: string;
}) {
  const { workspace } = useWorkspace();
  return (
    <Empty className={cn("flex-1 bg-background", className)}>
      <EmptyHeader>
        <EmptyMedia variant="icon">{firstVisit ? <ListChecks /> : <CircleCheck />}</EmptyMedia>
        <EmptyTitle>{firstVisit ? "Your queue starts with a block" : "Queue zero"}</EmptyTitle>
        <EmptyDescription>
          {firstVisit
            ? `${workspace.name} has no blocks yet. Add one, and what it needs from you lands here: approvals, questions, replies and the work you left open.`
            : `Nothing in ${workspace.name} is waiting for you. Open a block, or give the queue more to watch.`}
        </EmptyDescription>
      </EmptyHeader>
      <EmptyContent>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button variant={firstVisit ? "default" : "outline"} onClick={() => openOverlay("setup")}>
            <ListChecks data-icon="inline-start" />
            {firstVisit ? `Set up ${workspace.name}` : "Review setup"}
          </Button>
          <Button variant="outline" onClick={() => openOverlay("catalogue")}>
            <LayoutGrid data-icon="inline-start" />
            Add a block
          </Button>
        </div>
        {cleared > 0 && (
          <Button variant="ghost" size="sm" onClick={onRestore}>
            <Undo2 data-icon="inline-start" />
            Bring back {plural(cleared, "cleared row", "cleared rows")}
          </Button>
        )}
      </EmptyContent>
    </Empty>
  );
}

// ---------------------------------------------------------------- context pane

/**
 * The record a queue row is about, so the person can decide without leaving the queue. A record
 * peeked from the centre takes its place, because nothing else draws peeks while in the queue.
 */
export function ContextPane({ row, className }: { row: QueueRow | undefined; className?: string }) {
  const ws = useProto((s) => s.ws);
  const peek = useProto((s) => s.peek);
  const ref = peek ?? row?.record;
  const record = ref ? findRecord(ws, ref) : undefined;
  return (
    <aside
      aria-label="Context"
      className={cn("w-[22rem] shrink-0 flex-col border-l bg-background", className)}
    >
      {record ? (
        <Guard name={`queue-context-${record.ref}`}>
          <RecordView recordRef={record.ref} mode="peek" pinned={peek === null} />
        </Guard>
      ) : (
        <BlockContext row={row} />
      )}
    </aside>
  );
}

function BlockContext({ row }: { row: QueueRow | undefined }) {
  const block = row?.block;
  if (!block) {
    return (
      <Empty className="flex-1">
        <EmptyHeader>
          <EmptyTitle>No record to show</EmptyTitle>
          <EmptyDescription>
            This one comes from Snowblocks itself and is not about a record.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  const external = block.kind === "external";
  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b px-3 text-sm">
        <span className="font-medium">Context</span>
        <span className="truncate text-muted-foreground">The block this comes from</span>
      </header>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        <div className="flex items-start gap-3">
          <BlockIcon block={block} variant="tile" size="lg" />
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="font-medium">{block.name}</span>
            <span className="text-[13px] text-muted-foreground">{block.about}</span>
          </div>
        </div>
        {block.sections.length > 0 && (
          <ul className="flex flex-col gap-0.5">
            {block.sections.map((section) => (
              <li key={section.id}>
                <button
                  type="button"
                  onClick={() => openSection(block, section.id)}
                  className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="truncate">{section.name}</span>
                  {section.count !== undefined && (
                    <span className="ml-auto text-xs text-muted-foreground tabular-nums">
                      {section.count}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        )}
        <Button variant="outline" size="sm" className="self-start" onClick={() => openBlock(block)}>
          Open {block.name}
          {external ? <OpensOutside /> : <ArrowRight data-icon="inline-end" />}
        </Button>
        {external && block.external && (
          <p className="text-xs text-muted-foreground">
            Opens {block.external.host} in your browser, signed in as {block.external.account}.
          </p>
        )}
      </div>
    </>
  );
}
