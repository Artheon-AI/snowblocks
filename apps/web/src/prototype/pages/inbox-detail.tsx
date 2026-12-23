// PROTOTYPE ONLY. One Inbox item, read and answered in place: who sent it, what it says, what it
// needs from the person, and the record it is about.
import {
  ArrowRight,
  Ban,
  ChevronRight,
  CircleCheck,
  ExternalLink,
  Server,
  Settings2,
} from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord, type Block, type RecordItem } from "../data";
import {
  openRecord,
  openSettings,
  resolveInbox,
  useBlocks,
  useInbox,
  type InboxView,
} from "../nav";
import { ActorAvatar, BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { Field, FieldLabel, FieldLegend, FieldSet } from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { APPROVALS, fullWhen, knownBlock, senderKind, SIGN_INS, sourceName } from "./inbox-data";
import { typeLabel } from "./record-data";

/** The detail pane alone, without a page header. */
export function InboxDetail({ itemId, className }: { itemId: string; className?: string }) {
  const { items } = useInbox();
  const item = items.find((entry) => entry.id === itemId);
  if (!item) {
    return (
      <Empty className={cn("h-full", className)}>
        <EmptyHeader>
          <EmptyTitle>This item is not in this workspace's Inbox</EmptyTitle>
          <EmptyDescription>
            It may belong to another workspace, or its block was removed.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }
  return <Detail key={item.id} item={item} className={className} />;
}

function Detail({ item, className }: { item: InboxView; className: string | undefined }) {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const record = item.record ? findRecord(ws, item.record) : undefined;
  const recordBlock = record ? blocks.find((block) => block.id === record.block) : undefined;
  const source = item.block === "shell" ? undefined : knownBlock(blocks, item.block);
  const quoted = item.kind === "reply" || item.kind === "mention";

  return (
    <article
      className={cn(
        "@container mx-auto flex w-full max-w-[44rem] flex-col gap-(--space-5) px-(--space-6) py-(--space-5)",
        className,
      )}
    >
      <header className="flex flex-col gap-(--space-3-5)">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-(--space-2-5)">
          <Sender item={item} source={source} />
          <div className="min-w-40 flex-1">
            <p className="truncate text-sm font-medium">{item.from.name}</p>
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
              <span>{senderKind(item)}</span>
              <span aria-hidden>·</span>
              <time className="tabular-nums">{fullWhen(item)}</time>
              {!(item.from.type === "block" && item.from.name === source?.name) && (
                <Badge variant="outline" className="ml-0.5 gap-1.5 font-normal">
                  {source ? (
                    <BlockIcon block={source} className="size-3 rounded-[3px] text-[7px]" />
                  ) : (
                    <Server />
                  )}
                  {sourceName(blocks, item.block)}
                </Badge>
              )}
            </p>
          </div>
          {record && recordBlock && recordBlock.kind !== "external" && (
            // A phone has no room beside the sender. The record's card below opens it there.
            <Button
              variant="outline"
              size="sm"
              className="shrink-0 @max-md:hidden"
              onClick={() => openRecord(record.ref, { force: "page" })}
            >
              Open in {recordBlock.name}
              <ArrowRight data-icon="inline-end" />
            </Button>
          )}
        </div>
        <h2 className="type-title text-lg leading-snug text-balance">
          {item.updates ? item.summary : item.title}
        </h2>
      </header>

      {!item.updates && (
        <div
          className={cn(
            "flex flex-col gap-(--space-2-5) text-sm leading-relaxed",
            quoted && "rounded-xl border bg-(--wash) px-(--space-4) py-(--space-3)",
          )}
        >
          {item.body.map((paragraph) => (
            <p key={paragraph}>{paragraph}</p>
          ))}
        </div>
      )}

      <Needs item={item} source={source} />

      {item.updates && <Updates item={item} />}

      {record && <RecordCard record={record} block={knownBlock(blocks, record.block)} />}
    </article>
  );
}

function Sender({ item, source }: { item: InboxView; source: Block | undefined }) {
  if (item.from.type === "person" || item.from.type === "automation") {
    return <ActorAvatar who={item.from} />;
  }
  if (item.from.type === "block" && source) {
    return <BlockIcon block={source} variant="tile" size="sm" className="size-7" />;
  }
  return (
    <span
      aria-hidden
      className="grid size-7 shrink-0 place-items-center rounded-full border border-hair-2 bg-card text-icon"
    >
      <Server className="size-3.5" />
    </span>
  );
}

// ---------------------------------------------------------------- what the item needs

function Panel({ children }: { children: ReactNode }) {
  return (
    <section className="flex flex-col gap-(--space-3-5) rounded-xl border p-(--space-4)">
      {children}
    </section>
  );
}

function PanelTitle({ children }: { children: ReactNode }) {
  return <h3 className="text-sm font-medium">{children}</h3>;
}

/** What the person did, shown where the buttons were. */
function Resolved({ how }: { how: string }) {
  const declined = how.startsWith("Declined");
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {declined ? (
        <Ban className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      ) : (
        <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
      )}
      <span>
        <span className="font-medium">{how}</span>
        <span className="text-muted-foreground">, just now</span>
      </span>
      <button
        type="button"
        className="rounded-sm text-muted-foreground underline underline-offset-3 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
      >
        Undo
      </button>
    </p>
  );
}

function Needs({ item, source }: { item: InboxView; source: Block | undefined }) {
  if (item.kind === "approval") {
    const plan = APPROVALS[item.id];
    return (
      <Panel>
        <PanelTitle>{item.resolved ? "What you were asked" : "If you approve"}</PanelTitle>
        <ul className="flex flex-col gap-1.5 text-sm leading-relaxed">
          {(plan?.effects ?? [item.summary]).map((effect) => (
            <li key={effect} className="flex gap-2">
              <ArrowRight className="mt-1 size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              <span>{effect}</span>
            </li>
          ))}
        </ul>
        {item.resolved ? (
          <Resolved how={item.resolved} />
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={() => resolveInbox(item.id, "Approved by you")}>Approve</Button>
            <Button variant="outline" onClick={() => resolveInbox(item.id, "Declined by you")}>
              Decline
            </Button>
            <span className="text-xs text-muted-foreground">
              Declining leaves everything as it is.
            </span>
          </div>
        )}
      </Panel>
    );
  }

  if (item.kind === "question" && item.options) {
    return <Question item={item} options={item.options} />;
  }

  if (item.kind === "credentials") {
    const signIn = SIGN_INS[item.id];
    return (
      <Panel>
        {item.resolved ? (
          <Resolved how={item.resolved} />
        ) : (
          <>
            <div>
              <Button onClick={() => resolveInbox(item.id, "Signed in")}>
                {signIn?.label ?? "Sign in"}
                <ExternalLink data-icon="inline-end" />
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              {signIn?.note ?? "Opens the sign-in page in your browser."}
            </p>
          </>
        )}
      </Panel>
    );
  }

  if (item.kind === "connection") {
    const name = source?.name ?? "the app";
    return (
      <Panel>
        {item.resolved ? (
          <Resolved how={item.resolved} />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => resolveInbox(item.id, "Reconnected")}>
                Reconnect {name}
                <ExternalLink data-icon="inline-end" />
              </Button>
              <Button variant="outline" onClick={() => openSettings("workspace/connections")}>
                <Settings2 data-icon="inline-start" />
                Connection settings
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Renewing access opens {name} in your browser and takes about a minute.
            </p>
          </>
        )}
      </Panel>
    );
  }

  // Anything else that was answered keeps its answer on show.
  return item.resolved ? (
    <Panel>
      <Resolved how={item.resolved} />
    </Panel>
  ) : null;
}

function Question({ item, options }: { item: InboxView; options: string[] }) {
  const [choice, setChoice] = useState<string | null>(null);
  if (item.resolved) {
    return (
      <Panel>
        <Resolved how={item.resolved} />
      </Panel>
    );
  }
  return (
    <Panel>
      <FieldSet className="gap-2">
        <FieldLegend variant="label" className="mb-2.5 text-sm">
          Choose one
        </FieldLegend>
        <RadioGroup
          value={choice ?? ""}
          onValueChange={(value) => setChoice(String(value))}
          className="gap-1.5"
        >
          {options.map((option) => (
            <FieldLabel key={option} className="font-normal">
              <Field orientation="horizontal">
                <RadioGroupItem value={option} />
                <span className="text-sm">{option}</span>
              </Field>
            </FieldLabel>
          ))}
        </RadioGroup>
      </FieldSet>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={choice === null}
          onClick={() => choice !== null && resolveInbox(item.id, `You answered: ${choice}`)}
        >
          Answer
        </Button>
        <span className="text-xs text-muted-foreground">
          The automation continues with your answer.
        </span>
      </div>
    </Panel>
  );
}

// ---------------------------------------------------------------- automation updates

function Updates({ item }: { item: InboxView }) {
  const updates = item.updates ?? [];
  return (
    <section className="flex flex-col gap-(--space-3)">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-medium">Updates</h3>
        <span className="text-xs text-muted-foreground tabular-nums">{updates.length}</span>
        <span className="ml-auto text-xs text-muted-foreground">
          One row per automation, newest first
        </span>
      </div>
      <ol className="flex flex-col">
        {updates.map((update, index) => {
          const failed = update.text.startsWith("Could not");
          return (
            <li
              key={`${update.when}-${update.text}`}
              className="grid grid-cols-[6.75rem_0.5rem_minmax(0,1fr)] gap-x-3 text-sm"
            >
              <time className="pt-px text-xs leading-5 text-muted-foreground tabular-nums">
                {update.when}
              </time>
              <span className="relative flex justify-center" aria-hidden>
                <span
                  className={cn(
                    "mt-[7px] size-1.5 rounded-full",
                    failed ? "bg-mark-amber" : index === 0 ? "bg-foreground" : "bg-foreground/30",
                  )}
                />
                {index < updates.length - 1 && (
                  <span className="absolute top-4 -bottom-1 w-px bg-border" />
                )}
              </span>
              <p className="pb-(--space-3) leading-5">{update.text}</p>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

// ---------------------------------------------------------------- the record it is about

function RecordCard({ record, block }: { record: RecordItem; block: Block | undefined }) {
  const fields = record.fields.slice(0, 3);
  return (
    <section className="flex flex-col gap-(--space-2)">
      <h3 className="text-xs font-medium text-muted-foreground">About</h3>
      <button
        type="button"
        onClick={() => openRecord(record.ref)}
        className="group/card flex w-full flex-col gap-(--space-3) rounded-xl border p-(--space-3-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex items-center gap-3">
          {block && <BlockIcon block={block} variant="tile" size="md" />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{record.title}</span>
            <span className="truncate text-xs text-muted-foreground">{record.subtitle}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
            <span className="hidden @md:inline">
              {typeLabel(record.type)}
              {block ? ` in ${block.name}` : ""}
            </span>
            {block?.kind === "external" ? (
              <OpensOutside />
            ) : (
              <ChevronRight className="size-3.5 transition-transform group-hover/card:translate-x-0.5" />
            )}
          </span>
        </span>
        {fields.length > 0 && (
          <span className="grid grid-cols-3 gap-(--space-3) border-t pt-(--space-3)">
            {fields.map(([label, value]) => (
              <span key={label} className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">{label}</span>
                <span className="truncate text-sm">{value}</span>
              </span>
            ))}
          </span>
        )}
      </button>
    </section>
  );
}
