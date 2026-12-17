// PROTOTYPE ONLY. Home as one chronological stream of the day: the agenda, what arrived in the
// Inbox and what people, the agent and automations did, with a marker for now.
import { CalendarClock } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { go, openRecord, useActivity, useBlocks, useInbox, type InboxView } from "../nav";
import { ActorAvatar } from "../shared/identity";
import { Badge } from "../ui/badge";
import { clock, Lead, minutesOf, NOW, SectionHead, untilLabel, useAgenda } from "./home-parts";
import { isOpen, KIND, sourceName } from "./inbox-data";

type Entry = {
  key: string;
  minutes: number;
  time: string;
  mark: ReactNode;
  title: ReactNode;
  meta: ReactNode;
  onClick: (() => void) | undefined;
  upcoming?: boolean;
};

function InboxMark({ item }: { item: InboxView }) {
  const Icon = KIND[item.kind].icon;
  return (
    <Icon
      aria-label={KIND[item.kind].label}
      className={cn(
        "size-4",
        isOpen(item)
          ? item.severity === "critical"
            ? "text-destructive"
            : "text-warning"
          : "text-muted-foreground",
      )}
    />
  );
}

export default function HomeTimeline() {
  const blocks = useBlocks();
  const inbox = useInbox();
  const activity = useActivity();
  const agenda = useAgenda();
  const now = minutesOf(NOW) ?? 0;

  const fromInbox = (item: InboxView, minutes: number): Entry => ({
    key: item.id,
    minutes,
    time: item.when,
    mark: <InboxMark item={item} />,
    title: (
      <span className="flex min-w-0 items-center gap-2">
        <span className={cn("truncate", (item.unread || isOpen(item)) && "font-medium")}>
          {item.title}
        </span>
        {isOpen(item) && (
          <Badge
            variant="outline"
            className="hidden h-4.5 shrink-0 px-1.5 font-normal @md:inline-flex"
          >
            Needs you
          </Badge>
        )}
      </span>
    ),
    meta: item.resolved ?? `${sourceName(blocks, item.block)} · ${item.summary}`,
    onClick: () => go(`inbox/${item.id}`),
  });

  const entries: Entry[] = [];
  const carried: Entry[] = [];
  for (const item of inbox.items) {
    const minutes = minutesOf(item.when);
    if (item.day === "Today" && minutes !== null) entries.push(fromInbox(item, minutes));
    else if (isOpen(item)) carried.push(fromInbox(item, 0));
  }
  for (const item of activity) {
    const minutes = minutesOf(item.when);
    if (minutes === null) continue;
    // The Inbox already tells this one.
    const told = inbox.items.some(
      (entry) =>
        entry.day === "Today" &&
        entry.from.name === item.who.name &&
        minutesOf(entry.when) === minutes,
    );
    if (told) continue;
    const record = item.record;
    entries.push({
      key: item.id,
      minutes,
      time: clock(minutes),
      mark: <ActorAvatar who={item.who} size="sm" />,
      title: (
        <span className="truncate">
          <span className="font-medium">{item.who.name}</span> {item.text}
        </span>
      ),
      meta: sourceName(blocks, item.block),
      onClick: record ? () => openRecord(record) : undefined,
    });
  }
  for (const item of agenda) {
    const record = item.record;
    entries.push({
      key: `agenda-${item.time}`,
      minutes: minutesOf(item.time) ?? 0,
      time: item.time,
      mark: <CalendarClock className="size-4 text-muted-foreground" aria-label="Agenda" />,
      title: <span className="truncate font-medium">{item.title}</span>,
      meta: item.upcoming ? `${item.where} · ${untilLabel(item.time)}` : item.where,
      onClick: record ? () => openRecord(record) : undefined,
      upcoming: item.upcoming,
    });
  }
  entries.sort((a, b) => a.minutes - b.minutes);
  const earlier = entries.filter((entry) => entry.minutes <= now);
  const later = entries.filter((entry) => entry.minutes > now);

  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[46rem] flex-col gap-8 px-6 py-8">
        <Lead />
        {carried.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <SectionHead title="Still waiting from earlier" count={carried.length} />
            <ol className="flex flex-col">
              {carried.map((entry) => (
                <Row key={entry.key} entry={entry} />
              ))}
            </ol>
          </section>
        )}
        {entries.length > 0 && (
          <section className="flex flex-col gap-1.5">
            <SectionHead title="Today" />
            <ol className="flex flex-col">
              {earlier.map((entry) => (
                <Row key={entry.key} entry={entry} />
              ))}
              <li
                aria-label={`Now, ${NOW}`}
                className="grid grid-cols-[3.75rem_1.25rem_minmax(0,1fr)] items-center gap-x-3 py-2"
              >
                <time className="text-right text-xs font-semibold tabular-nums">{NOW}</time>
                <span className="flex justify-center" aria-hidden>
                  <span className="size-2 rounded-full bg-foreground" />
                </span>
                <span className="flex items-center gap-3 text-xs font-semibold">
                  Now
                  <span className="h-px flex-1 bg-foreground/25" aria-hidden />
                </span>
              </li>
              {later.map((entry) => (
                <Row key={entry.key} entry={entry} />
              ))}
              {later.length === 0 && (
                <li className="grid grid-cols-[3.75rem_1.25rem_minmax(0,1fr)] gap-x-3 py-2 text-[13px] text-muted-foreground">
                  <span className="col-start-3">Nothing else is planned today.</span>
                </li>
              )}
            </ol>
          </section>
        )}
      </div>
    </div>
  );
}

function Row({ entry }: { entry: Entry }) {
  const inner = (
    <>
      <time
        className={cn(
          "pt-px text-right text-xs leading-5 tabular-nums",
          entry.upcoming ? "font-medium text-foreground" : "text-muted-foreground",
        )}
      >
        {entry.time}
      </time>
      <span className="flex h-5 items-center justify-center">{entry.mark}</span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="flex min-w-0 text-[13px] leading-5">{entry.title}</span>
        <span className="truncate text-xs text-muted-foreground">{entry.meta}</span>
      </span>
    </>
  );
  const grid =
    "-mx-2 grid w-[calc(100%+1rem)] grid-cols-[3.75rem_1.25rem_minmax(0,1fr)] gap-x-3 rounded-lg px-2 py-2 text-left";
  return (
    <li>
      {entry.onClick ? (
        <button
          type="button"
          onClick={entry.onClick}
          className={cn(
            grid,
            "outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
          )}
        >
          {inner}
        </button>
      ) : (
        <div className={grid}>{inner}</div>
      )}
    </li>
  );
}
