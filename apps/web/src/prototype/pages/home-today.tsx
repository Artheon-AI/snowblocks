// PROTOTYPE ONLY. Home variation "today": Linear "My issues" meets a daily operating cockpit —
// urgent Inbox items, filterable Assigned / Created / Following work across blocks, outreach due,
// and an interactive week schedule.
import { ArrowRight, CalendarClock, Circle, CircleCheck } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { go, useBlocks, useInbox } from "../nav";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Badge } from "../ui/badge";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import {
  DUE_GROUPS,
  MEETINGS,
  OUTREACH_TODAY,
  TODAY_INDEX,
  WEEK_DAYS,
  WORK,
  type Meeting,
  type WorkItem,
} from "./home-data";
import {
  HomeCanvas,
  jump,
  Lead,
  minutesOf,
  NeedsYouStrip,
  NOW,
  QuietWorkspaceFallback,
  RowButton,
  SectionHead,
  TextLink,
  untilLabel,
} from "./home-parts";

type WorkList = WorkItem["list"];

const WORK_TABS: { id: WorkList; label: string }[] = [
  { id: "assigned", label: "Assigned" },
  { id: "created", label: "Created" },
  { id: "following", label: "Following" },
];

export default function HomeToday() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  const [list, setList] = useState<WorkList>("assigned");
  const [doneIds, setDoneIds] = useState<string[]>([]);
  const [selectedDay, setSelectedDay] = useState<number>(TODAY_INDEX);

  const installed = new Set(blocks.map((block) => block.id));
  const blockById = new Map(blocks.map((block) => [block.id, block]));

  const work = (WORK[ws] ?? []).filter((item) => installed.has(item.block));
  const outreach = installed.has("outreach") ? (OUTREACH_TODAY[ws] ?? []) : [];
  const hasBooking = installed.has("booking");
  const meetings = hasBooking ? (MEETINGS[ws] ?? []) : [];

  const availableLists = WORK_TABS.filter((tab) => work.some((item) => item.list === tab.id));
  const activeList = availableLists.some((tab) => tab.id === list)
    ? list
    : (availableLists[0]?.id ?? "assigned");
  const visibleWork = work.filter((item) => item.list === activeList);

  const toggleDone = (id: string) => {
    setDoneIds((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  };

  const hasContent =
    needsYou.length > 0 || work.length > 0 || outreach.length > 0 || meetings.length > 0;
  const showSchedule = meetings.length > 0;

  return (
    <HomeCanvas maxWidth={showSchedule ? "max-w-[74rem]" : "max-w-[50rem]"}>
      <Lead />

      {!hasContent ? (
        <QuietWorkspaceFallback
          blocks={blocks}
          reason={
            blocks.every((block) => block.kind === "external")
              ? "Tasks and calendar events from external tools stay in those apps. Add a native block to manage your daily work here."
              : "Nothing is scheduled or assigned to you in this workspace yet."
          }
        />
      ) : (
        <div
          className={cn(
            "grid gap-x-10 gap-y-8",
            showSchedule ? "grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_20.5rem]" : "grid-cols-1",
          )}
        >
          <div className="flex min-w-0 flex-col gap-8">
            <NeedsYouStrip limit={3} />

            {work.length > 0 && (
              <section className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-2.5">
                  <div className="flex items-center gap-2">
                    <h3 className="text-[13px] font-semibold tracking-tight">My work</h3>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      {visibleWork.length}
                    </span>
                  </div>
                  {availableLists.length > 1 && (
                    <ToggleGroup
                      aria-label="Filter my work"
                      variant="outline"
                      size="sm"
                      spacing={0}
                      value={[activeList]}
                      onValueChange={(next) => {
                        const chosen = next[0] as WorkList | undefined;
                        if (chosen) setList(chosen);
                      }}
                    >
                      {availableLists.map((tab) => {
                        const count = work.filter((item) => item.list === tab.id).length;
                        return (
                          <ToggleGroupItem
                            key={tab.id}
                            value={tab.id}
                            className="gap-1.5 px-2.5 text-xs"
                          >
                            {tab.label}
                            <span className="text-muted-foreground tabular-nums">{count}</span>
                          </ToggleGroupItem>
                        );
                      })}
                    </ToggleGroup>
                  )}
                </div>

                {activeList === "assigned" ? (
                  <div className="flex flex-col gap-5">
                    {DUE_GROUPS.map((group) => {
                      const items = visibleWork.filter((item) => item.due === group.id);
                      if (items.length === 0) return null;
                      return (
                        <div key={group.id} className="flex flex-col gap-1">
                          <h4 className="flex items-center gap-2 pb-0.5 text-xs font-medium text-muted-foreground">
                            <span>{group.label}</span>
                            <span className="tabular-nums">{items.length}</span>
                          </h4>
                          <ul className="flex flex-col">
                            {items.map((item) => (
                              <WorkRow
                                key={item.id}
                                item={item}
                                block={blockById.get(item.block)}
                                checkable
                                done={doneIds.includes(item.id)}
                                onToggle={() => toggleDone(item.id)}
                              />
                            ))}
                          </ul>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <ul className="flex flex-col">
                    {visibleWork.map((item) => (
                      <WorkRow
                        key={item.id}
                        item={item}
                        block={blockById.get(item.block)}
                        checkable={activeList === "created"}
                        done={doneIds.includes(item.id)}
                        onToggle={() => toggleDone(item.id)}
                      />
                    ))}
                  </ul>
                )}
              </section>
            )}

            {outreach.length > 0 && (
              <section className="flex flex-col gap-1.5">
                <SectionHead
                  title="Outreach today"
                  count={outreach.length}
                  action={
                    <TextLink onClick={() => go("b/outreach/replies")}>Open Outreach</TextLink>
                  }
                />
                <ul className="flex flex-col">
                  {outreach.map((entry) => {
                    const block = blockById.get("outreach");
                    return (
                      <li key={entry.title}>
                        <RowButton onClick={() => jump(entry.jump)} className="items-center">
                          {block && <BlockIcon block={block} variant="tile" size="sm" />}
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate text-[13px] font-medium">{entry.title}</span>
                            <span className="truncate text-xs text-muted-foreground">
                              {entry.note}
                            </span>
                          </span>
                          <ArrowRight
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </RowButton>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>

          {showSchedule && (
            <aside className="flex flex-col gap-3">
              <WeekSchedule
                meetings={meetings}
                selectedDay={selectedDay}
                onSelectDay={setSelectedDay}
              />
            </aside>
          )}
        </div>
      )}
    </HomeCanvas>
  );
}

function WorkRow({
  item,
  block,
  checkable,
  done,
  onToggle,
}: {
  item: WorkItem;
  block: Block | undefined;
  checkable: boolean;
  done: boolean;
  onToggle: () => void;
}) {
  return (
    <li className="group -mx-2 flex items-start gap-2 rounded-lg px-2 py-1.5 hover:bg-muted/60">
      {checkable ? (
        <button
          type="button"
          onClick={onToggle}
          aria-label={done ? `Mark "${item.title}" not done` : `Mark "${item.title}" done`}
          aria-pressed={done}
          className="mt-0.5 shrink-0 rounded-full text-muted-foreground/60 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          {done ? <CircleCheck className="size-4 text-success" /> : <Circle className="size-4" />}
        </button>
      ) : block ? (
        <span className="mt-0.5 shrink-0">
          <BlockIcon block={block} className="size-4 text-muted-foreground" />
        </span>
      ) : null}

      <button
        type="button"
        onClick={() => jump(item.jump)}
        className="flex min-w-0 flex-1 items-start gap-3 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span
            className={cn(
              "truncate text-[13px] font-medium",
              done && "text-muted-foreground line-through",
            )}
          >
            {item.title}
          </span>
          <span className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {checkable && block && (
              <>
                <BlockIcon block={block} className="size-3 shrink-0" />
                <span>{block.name}</span>
                <span aria-hidden>·</span>
              </>
            )}
            <span className="truncate">{item.about}</span>
            {item.note && (
              <>
                <span aria-hidden>·</span>
                <span className="text-foreground/80">{item.note}</span>
              </>
            )}
          </span>
        </span>
        <span className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">
          {item.dueLabel}
        </span>
      </button>
    </li>
  );
}

function WeekSchedule({
  meetings,
  selectedDay,
  onSelectDay,
}: {
  meetings: Meeting[];
  selectedDay: number;
  onSelectDay: (day: number) => void;
}) {
  const now = minutesOf(NOW) ?? 0;
  const dayMeetings = meetings.filter((meeting) => meeting.day === selectedDay);
  const nextToday =
    selectedDay === TODAY_INDEX
      ? dayMeetings.find((meeting) => (minutesOf(meeting.start) ?? 0) > now)
      : undefined;

  return (
    <section className="flex flex-col gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-[13px] font-semibold tracking-tight">
          <CalendarClock className="size-3.5 text-muted-foreground" aria-hidden />
          Schedule
        </h3>
        <TextLink onClick={() => go("b/booking/calendar")}>Calendar</TextLink>
      </div>

      <div className="grid grid-cols-5 gap-1" role="tablist" aria-label="Days of the week">
        {WEEK_DAYS.map((label, index) => {
          const [weekday, dayNum] = label.split(" ");
          const count = meetings.filter((meeting) => meeting.day === index).length;
          const active = index === selectedDay;
          const isToday = index === TODAY_INDEX;
          return (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectDay(index)}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-lg py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                active
                  ? "bg-foreground text-background"
                  : "text-muted-foreground hover:bg-muted hover:text-foreground",
              )}
            >
              <span className="text-[11px]">{weekday}</span>
              <span
                className={cn(
                  "font-semibold tabular-nums",
                  isToday && !active && "text-foreground",
                )}
              >
                {dayNum}
              </span>
              <span
                aria-hidden
                className={cn(
                  "size-1 rounded-full",
                  count === 0 ? "bg-transparent" : active ? "bg-background/70" : "bg-foreground/40",
                )}
              />
            </button>
          );
        })}
      </div>

      {dayMeetings.length === 0 ? (
        <p className="py-4 text-center text-xs text-muted-foreground">
          No meetings on {WEEK_DAYS[selectedDay]}.
        </p>
      ) : (
        <ul className="flex flex-col gap-1">
          {dayMeetings.map((meeting) => {
            const past =
              selectedDay < TODAY_INDEX ||
              (selectedDay === TODAY_INDEX && (minutesOf(meeting.start) ?? 0) <= now);
            const isNext = meeting === nextToday;
            return (
              <li key={`${String(meeting.day)}-${meeting.start}-${meeting.title}`}>
                <RowButton onClick={() => jump(meeting.jump)} className="gap-2.5 py-2">
                  <span className="flex w-11 shrink-0 flex-col text-xs tabular-nums">
                    <time
                      className={cn(past ? "text-muted-foreground" : "font-medium text-foreground")}
                    >
                      {meeting.start}
                    </time>
                    <span className="text-[11px] text-muted-foreground">{meeting.minutes}m</span>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span
                      className={cn(
                        "truncate text-[13px]",
                        past ? "text-muted-foreground" : "font-medium",
                      )}
                    >
                      {meeting.title}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {meeting.with}
                      {isNext && ` · ${untilLabel(meeting.start)}`}
                    </span>
                    {meeting.kind === "proposed" && (
                      <Badge
                        variant="outline"
                        className="mt-1 w-fit border-warning/50 px-1.5 py-0 text-[11px] font-normal text-warning"
                      >
                        Not confirmed
                      </Badge>
                    )}
                  </span>
                </RowButton>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
