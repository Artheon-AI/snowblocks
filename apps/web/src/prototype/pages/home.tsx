// PROTOTYPE ONLY. Home: what needs the person and where they left off.
// Tweak "home": brief (a readable briefing), widgets (one card per block), timeline (the day
// as one stream). With no blocks yet, Home is the getting-started page.
// Sections with nothing to show are left out, so an external-only workspace still reads well.
import { ChevronRight, Home } from "lucide-react";

import { cn } from "@/lib/utils";

import type { ActivityItem, Block } from "../data";
import {
  go,
  openBlock,
  openRecord,
  parseAt,
  useActivity,
  useBlocks,
  useInbox,
  useResume,
} from "../nav";
import { PageHeader } from "../shared/content";
import { ActorAvatar, BlockIcon, OpensOutside } from "../shared/identity";
import { useTweak } from "../tweaks";
import HomeFirst from "./home-first";
import {
  Lead,
  RowButton,
  SectionHead,
  TextLink,
  untilLabel,
  useAgenda,
  type AgendaItem,
} from "./home-parts";
import HomeTimeline from "./home-timeline";
import HomeWidgets from "./home-widgets";
import { isOpen, KIND, sourceName } from "./inbox-data";

export default function HomePage() {
  const variant = useTweak("home");
  const blocks = useBlocks();
  return (
    <>
      <PageHeader title="Home" icon={<Home className="size-4 shrink-0 text-muted-foreground" />} />
      {blocks.length === 0 ? (
        <HomeFirst />
      ) : variant === "widgets" ? (
        <HomeWidgets />
      ) : variant === "timeline" ? (
        <HomeTimeline />
      ) : (
        <Brief />
      )}
    </>
  );
}

// ---------------------------------------------------------------- briefing

function Brief() {
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  const resume = useResume();
  const activity = useActivity();
  const agenda = useAgenda();
  const onlyApps = blocks.every((block) => block.kind === "external");
  const quiet = needsYou.length + resume.length + activity.length + agenda.length === 0;

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "mx-auto grid w-full max-w-[46rem] gap-x-14 px-6 py-8",
          agenda.length > 0 && "@4xl:max-w-[67rem] @4xl:grid-cols-[minmax(0,1fr)_17rem]",
        )}
      >
        <Lead className={cn("mb-9", agenda.length > 0 && "@4xl:col-span-2")} />
        <div className="flex min-w-0 flex-col gap-9">
          <NeedsYou />
          {agenda.length > 0 && (
            <div className="@4xl:hidden">
              <Today agenda={agenda} />
            </div>
          )}
          <Resume />
          <Away activity={activity} />
          {(onlyApps || quiet) && <BlockList blocks={blocks} onlyApps={onlyApps} />}
        </div>
        {agenda.length > 0 && (
          <aside className="hidden @4xl:block">
            <Today agenda={agenda} />
          </aside>
        )}
      </div>
    </div>
  );
}

function NeedsYou() {
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  if (needsYou.length === 0) return null;
  const shown = needsYou.slice(0, 3);
  const more = needsYou.length - shown.length;
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead
        title="Needs you"
        count={needsYou.length}
        action={
          <TextLink onClick={() => go("inbox")}>
            {more > 0 ? `${String(more)} more, all in Inbox` : "All in Inbox"}
          </TextLink>
        }
      />
      <ul className="flex flex-col">
        {shown.map((item) => {
          const Icon = KIND[item.kind].icon;
          return (
            <li key={item.id}>
              <RowButton onClick={() => go(`inbox/${item.id}`)}>
                <Icon
                  aria-label={KIND[item.kind].label}
                  className={cn(
                    "mt-0.5 size-4 shrink-0",
                    isOpen(item) && item.severity === "critical"
                      ? "text-destructive"
                      : "text-warning",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{item.summary}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
                  <time className="tabular-nums">{item.when}</time>
                  <span>{sourceName(blocks, item.block)}</span>
                </span>
              </RowButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Resume() {
  const blocks = useBlocks();
  const resume = useResume();
  if (resume.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead title="Pick up where you left off" />
      <ul className="flex flex-col">
        {resume.map((item) => {
          const place = parseAt(item.at);
          const block =
            place.kind === "block" ? blocks.find((entry) => entry.id === place.block) : undefined;
          return (
            <li key={`${item.at}-${item.title}`}>
              <RowButton
                onClick={() => go(item.at, { peek: item.peek ?? null })}
                className="items-center"
              >
                {block && <BlockIcon block={block} variant="tile" size="sm" />}
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {item.where} · {item.note}
                  </span>
                </span>
                <time className="shrink-0 text-xs text-muted-foreground tabular-nums">
                  {item.when}
                </time>
              </RowButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Today({ agenda }: { agenda: AgendaItem[] }) {
  const next = agenda.find((entry) => entry.upcoming);
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead title="Today" count={agenda.length} />
      <ul className="flex flex-col">
        {agenda.map((entry) => (
          <li key={entry.time}>
            <RowButton onClick={entry.record ? () => openRecord(entry.record ?? "") : undefined}>
              <time
                className={cn(
                  "w-10 shrink-0 text-[13px] tabular-nums",
                  entry.upcoming ? "font-medium" : "text-muted-foreground",
                )}
              >
                {entry.time}
              </time>
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className={cn("text-[13px]", !entry.upcoming && "text-muted-foreground")}>
                  {entry.title}
                </span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <BlockIcon block={entry.block} className="size-3.5" />
                  <span>
                    {entry.where}
                    {entry === next && ` · ${untilLabel(entry.time)}`}
                  </span>
                </span>
              </span>
            </RowButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

const AWAY_GROUPS: { type: ActivityItem["who"]["type"]; label: string }[] = [
  { type: "agent", label: "Your agent" },
  { type: "person", label: "Teammates" },
  { type: "automation", label: "Automations" },
];

function Away({ activity }: { activity: ActivityItem[] }) {
  if (activity.length === 0) return null;
  return (
    <section className="flex flex-col gap-3">
      <SectionHead title="While you were away" />
      {AWAY_GROUPS.map((group) => {
        const items = activity.filter((item) => item.who.type === group.type);
        if (items.length === 0) return null;
        return (
          <div key={group.type} className="flex flex-col">
            <h4 className="pb-0.5 text-xs font-medium text-muted-foreground">{group.label}</h4>
            <ul className="flex flex-col">
              {items.map((item) => (
                <li key={item.id}>
                  <RowButton
                    onClick={item.record ? () => openRecord(item.record ?? "") : undefined}
                    className="gap-2.5 py-1.5"
                  >
                    <ActorAvatar who={item.who} size="sm" />
                    <span className="min-w-0 flex-1 text-[13px] leading-5">
                      <span className="font-medium">{item.who.name}</span> {item.text}
                    </span>
                    <time className="shrink-0 text-xs leading-5 text-muted-foreground tabular-nums">
                      {item.when}
                    </time>
                  </RowButton>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

const CONNECTION: Record<string, string> = {
  connected: "Connected",
  expired: "Connection expired",
  "not-connected": "Not connected",
};

/** The way in when little else is on the page: an external-only workspace, or a quiet day. */
function BlockList({ blocks, onlyApps }: { blocks: Block[]; onlyApps: boolean }) {
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead title={onlyApps ? "Your apps" : "Your blocks"} count={blocks.length} />
      <ul className="flex flex-col">
        {blocks.map((block) => (
          <li key={block.id}>
            <RowButton onClick={() => openBlock(block)} className="items-center">
              <BlockIcon block={block} variant="tile" size="sm" />
              <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate text-[13px] font-medium">{block.name}</span>
                <span className="truncate text-xs text-muted-foreground">
                  {block.external ? block.external.host : block.about}
                </span>
              </span>
              {block.external ? (
                <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                  <span className="flex items-center gap-1.5">
                    <span
                      aria-hidden
                      className={cn(
                        "size-1.5 rounded-full",
                        block.external.status === "connected"
                          ? "bg-success"
                          : block.external.status === "expired"
                            ? "bg-warning"
                            : "bg-muted-foreground/40",
                      )}
                    />
                    {CONNECTION[block.external.status]}
                  </span>
                  <OpensOutside />
                </span>
              ) : (
                <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              )}
            </RowButton>
          </li>
        ))}
      </ul>
    </section>
  );
}
