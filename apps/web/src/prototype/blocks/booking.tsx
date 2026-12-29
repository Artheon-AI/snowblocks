// PROTOTYPE ONLY. Booking: a week calendar with today's agenda, meeting types and availability.
// Synthetic data. "Today" is Wednesday 16 December.
import { Copy, Link2, Plus, Video } from "lucide-react";

import { cn } from "@/lib/utils";

import { findRecord, PEOPLE, type RecordItem } from "../data";
import { BesideButton } from "../shared/beside-button";
import { ActorAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "../ui/popover";
import { InCrm } from "./crm/connect/lead";
import { Switch } from "../ui/switch";
import { TableCell } from "../ui/table";
import {
  byWs,
  DataTable,
  Filter,
  GroupLabel,
  Num,
  Row,
  Spacer,
  Status,
  Th,
  Toolbar,
  useWs,
  XLink,
  focusName,
  openHere,
  onNameKey,
} from "./kit";

const DAYS = [
  ["Mon", "14"],
  ["Tue", "15"],
  ["Wed", "16"],
  ["Thu", "17"],
  ["Fri", "18"],
] as const;
const TODAY = 2;
const FIRST_HOUR = 8;
const LAST_HOUR = 18;
const HOUR = 52;
/** 12:10, for the line that marks the time now. */
const NOW = 12 + 10 / 60;

type Meeting = {
  day: number;
  start: number;
  minutes: number;
  title: string;
  with: string;
  ref?: string;
  company?: string;
  kind: "external" | "internal" | "proposed";
};

const MEETINGS = {
  labs: [
    { day: 0, start: 9, minutes: 15, title: "Standup", with: "Team", kind: "internal" },
    {
      day: 0,
      start: 13,
      minutes: 30,
      title: "Discovery call, Brakel",
      with: "Lotte Vermeer, Joost Hendriks",
      kind: "external",
    },
    { day: 1, start: 9, minutes: 15, title: "Standup", with: "Team", kind: "internal" },
    {
      day: 1,
      start: 14,
      minutes: 45,
      title: "Fjordline quarterly review",
      with: "Hanne Brekke",
      kind: "external",
    },
    { day: 2, start: 9, minutes: 15, title: "Standup", with: "Team", kind: "internal" },
    {
      day: 2,
      start: 11,
      minutes: 45,
      title: "Weekly pipeline with Jonas",
      with: "Jonas Reiter",
      kind: "internal",
    },
    {
      day: 2,
      start: 14.5,
      minutes: 30,
      title: "Pilot terms with Ines Castell",
      with: "Ines Castell, Ruben de Wit",
      ref: "meeting:halden-intro",
      company: "company:halden",
      kind: "external",
    },
    { day: 3, start: 9, minutes: 15, title: "Standup", with: "Team", kind: "internal" },
    {
      day: 3,
      start: 15,
      minutes: 45,
      title: "Shift swaps demo, Kestrel",
      with: "Tomás Ferreira",
      company: "company:kestrel",
      kind: "proposed",
    },
    {
      day: 4,
      start: 10,
      minutes: 30,
      title: "Quarterly billing, Lumen & Rye",
      with: "Callum Reid",
      company: "company:lumen",
      kind: "external",
    },
    {
      day: 3,
      start: 11,
      minutes: 20,
      title: "Intro call, Nordhavn",
      with: "Mikkel Aas, Signe Toft",
      kind: "external",
    },
    {
      day: 4,
      start: 13,
      minutes: 60,
      title: "Content planning",
      with: "Priya Nair",
      kind: "internal",
    },
  ],
  advisory: [
    {
      day: 0,
      start: 9,
      minutes: 30,
      title: "Sable & Stone monthly",
      with: "Pieter Claes",
      company: "company:sable",
      kind: "external",
    },
    {
      day: 2,
      start: 10,
      minutes: 60,
      title: "Halden Group check-in",
      with: "Anneke Vos",
      company: "company:halden-group",
      kind: "external",
    },
    {
      day: 3,
      start: 14,
      minutes: 60,
      title: "Pembroke audit scoping",
      with: "Harriet Moss",
      company: "company:pembroke",
      kind: "external",
    },
  ],
} satisfies Record<string, Meeting[]>;

const clock = (hours: number) =>
  `${String(Math.floor(hours)).padStart(2, "0")}:${String(Math.round((hours % 1) * 60)).padStart(2, "0")}`;

const COLLEAGUES = new Set(["Team", ...PEOPLE.map((person) => person.name)]);
/** Who comes from outside, each with the contact they are, or the way to make them one. */
function Guests({ meeting }: { meeting: Meeting }) {
  const guests = meeting.with.split(", ").filter((name) => !COLLEAGUES.has(name));
  return (
    <ul className="flex flex-col gap-(--space-1-5)">
      {guests.map((name) => (
        <li key={name} className="flex min-h-(--ctl-sm) items-center gap-2">
          <ActorAvatar who={{ type: "person", name }} size="sm" />
          <span className="min-w-0 flex-1 truncate">{name}</span>
          <InCrm person={{ name, from: "booking" }} className="shrink-0" />
        </li>
      ))}
    </ul>
  );
}

function MeetingBlock({ meeting, record }: { meeting: Meeting; record?: RecordItem | undefined }) {
  const peek = useProto((s) => s.peek);
  const tall = meeting.minutes >= 45;
  const short = meeting.minutes < 30;
  const className = cn(
    "absolute inset-x-1 flex flex-col overflow-hidden rounded-md border px-1.5 py-0.5 text-left text-xs leading-tight outline-none focus-visible:ring-2 focus-visible:ring-ring",
    short && "justify-center py-0 text-[11px]",
    meeting.kind === "external" && "border-info/30 bg-info/10",
    meeting.kind === "internal" && "border-transparent bg-(--wash-on) text-muted-foreground",
    meeting.kind === "proposed" && "border-dashed border-hair-3 bg-background",
    (record || meeting.kind !== "internal") && "cursor-pointer hover:border-info/60",
    record && peek === record.ref && "border-info ring-1 ring-info",
  );
  const style = {
    top: (meeting.start - FIRST_HOUR) * HOUR + 1,
    height: Math.max(18, (meeting.minutes / 60) * HOUR - 2),
  };
  const body = (
    <>
      <span
        className={cn("truncate font-medium", meeting.kind !== "internal" && "text-foreground")}
      >
        {meeting.title}
      </span>
      {tall && (
        <span className="truncate text-muted-foreground tabular-nums">
          {clock(meeting.start)} {meeting.kind === "proposed" ? "proposed" : meeting.with}
        </span>
      )}
    </>
  );
  if (!record && meeting.kind !== "internal")
    return (
      <Popover>
        <PopoverTrigger render={<button type="button" className={className} style={style} />}>
          {body}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-80 gap-(--space-3) p-(--space-3-5)">
          <div>
            <PopoverTitle>{meeting.title}</PopoverTitle>
            <p className="text-text-2 tabular-nums">
              {DAYS[meeting.day]?.join(" ")} December, {clock(meeting.start)}, {meeting.minutes} min
            </p>
          </div>
          <Guests meeting={meeting} />
        </PopoverContent>
      </Popover>
    );
  if (!record) {
    return (
      <div className={className} style={style}>
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      className={className}
      style={style}
      data-record-name={record.ref}
      onKeyDown={(event) => onNameKey(event, record.ref)}
      onClick={(event) => openHere(record.ref, event)}
    >
      {body}
    </button>
  );
}

function Week({ meetings }: { meetings: Meeting[] }) {
  const ws = useWs();
  const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, index) => FIRST_HOUR + index);
  return (
    <div className="min-w-0 flex-1 overflow-x-auto @max-2xl:hidden">
      <div className="min-w-[40rem]">
        <div className="sticky top-0 z-10 grid grid-cols-[3.5rem_repeat(5,1fr)] border-b bg-background">
          <div />
          {DAYS.map(([name, date], index) => (
            <div
              key={name}
              className={cn(
                "flex items-center gap-1.5 border-l px-2 py-(--space-2) text-xs",
                index === TODAY ? "font-medium text-foreground" : "text-muted-foreground",
              )}
            >
              {name}
              <span
                className={cn(
                  "grid h-5 min-w-5 place-items-center rounded-full px-1 tabular-nums",
                  index === TODAY && "bg-acc-fill text-on-acc",
                )}
              >
                {date}
              </span>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-[3.5rem_repeat(5,1fr)]">
          <div className="relative">
            {hours.map((hour) => (
              <div
                key={hour}
                className="pr-2 text-right text-[11px] text-muted-foreground tabular-nums"
                style={{ height: HOUR }}
              >
                <span className="relative -top-1.5">{hour === FIRST_HOUR ? "" : clock(hour)}</span>
              </div>
            ))}
          </div>
          {DAYS.map(([name], day) => (
            <div key={name} className={cn("relative border-l", day === TODAY && "bg-(--wash)")}>
              {hours.map((hour) => (
                <div key={hour} className="border-b border-hair" style={{ height: HOUR }} />
              ))}
              {meetings
                .filter((meeting) => meeting.day === day)
                .map((meeting) => (
                  <MeetingBlock
                    key={`${meeting.title}-${String(meeting.start)}`}
                    meeting={meeting}
                    record={meeting.ref ? findRecord(ws, meeting.ref) : undefined}
                  />
                ))}
              {day === TODAY && (
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 z-10 h-px bg-destructive"
                  style={{ top: (NOW - FIRST_HOUR) * HOUR }}
                >
                  <span className="absolute -top-[3px] -left-[3px] size-[7px] rounded-full bg-destructive" />
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function AgendaItem({ meeting }: { meeting: Meeting }) {
  const ws = useWs();
  const record = meeting.ref ? findRecord(ws, meeting.ref) : undefined;
  const peek = useProto((s) => s.peek);
  return (
    <li
      onClick={record ? (event) => openHere(record.ref, event) : undefined}
      className={cn(
        "group/row flex gap-3 rounded-lg px-2 py-(--space-2) text-sm",
        record && "cursor-pointer hover:bg-(--wash-hover)",
        record && peek === record.ref && "bg-(--wash-on)",
      )}
    >
      <div className="w-11 shrink-0 text-muted-foreground tabular-nums">{clock(meeting.start)}</div>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        {record ? (
          <span className="flex min-w-0 items-center gap-1.5">
            <button
              type="button"
              data-record-name={record.ref}
              onKeyDown={(event) => onNameKey(event, record.ref)}
              onClick={(event) => {
                event.stopPropagation();
                openHere(record.ref, event);
              }}
              className="min-w-0 truncate rounded-sm text-left font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
            >
              {meeting.title}
            </button>
            <BesideButton
              of={record.ref}
              name={record.title}
              open={peek === record.ref}
              onOpen={focusName}
              className={cn(
                "-my-1 ml-auto max-sm:hidden",
                peek !== record.ref &&
                  "opacity-0 group-hover/row:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          </span>
        ) : (
          <span className="truncate font-medium">{meeting.title}</span>
        )}
        <span className="truncate text-xs text-muted-foreground">
          {meeting.minutes} min
          {(record || meeting.kind === "internal") && `, ${meeting.with}`}
        </span>
        {!record && meeting.kind !== "internal" && (
          <span className="-ml-px pt-1">
            <Guests meeting={meeting} />
          </span>
        )}
        {(meeting.company || meeting.kind === "proposed") && (
          <span className="flex items-center gap-2 text-xs">
            {meeting.company && <XLink to={meeting.company} />}
            {meeting.kind === "proposed" && <Status tone="warning">Proposed</Status>}
          </span>
        )}
      </div>
      {meeting.kind === "external" && meeting.day === TODAY && (
        <Video className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" aria-label="Video call" />
      )}
    </li>
  );
}

function Calendar() {
  const ws = useWs();
  const meetings: Meeting[] = byWs<Meeting>(ws, MEETINGS);
  const today = meetings.filter((meeting) => meeting.day === TODAY);
  const later = meetings.filter((meeting) => meeting.day > TODAY && meeting.kind !== "internal");
  return (
    <>
      <Toolbar>
        <Button size="sm" variant="outline">
          Today
        </Button>
        <span className="text-sm font-medium">14 to 18 December</span>
        <Spacer />
        <Filter label="Show" value="Week" />
        <Button size="sm">
          <Link2 data-icon="inline-start" />
          Share availability
        </Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1">
        <Week meetings={meetings} />
        <aside className="w-72 shrink-0 overflow-y-auto border-l pb-(--space-4) @max-2xl:w-full @max-2xl:border-l-0">
          <GroupLabel aside={today.length}>Today, Wednesday 16 December</GroupLabel>
          <ul className="px-2">
            {today.map((meeting) => (
              <AgendaItem key={`${meeting.title}-${String(meeting.start)}`} meeting={meeting} />
            ))}
          </ul>
          {later.length > 0 && (
            <>
              <GroupLabel>Later this week</GroupLabel>
              <ul className="px-2">
                {later.map((meeting) => (
                  <AgendaItem key={`${meeting.title}-${String(meeting.start)}`} meeting={meeting} />
                ))}
              </ul>
            </>
          )}
        </aside>
      </div>
    </>
  );
}

const TYPES = [
  ["Intro call", 20, "Video", "book.tidewater.example/mara/intro", 14, true],
  ["Pilot review", 30, "Video", "book.tidewater.example/mara/pilot", 3, true],
  [
    "Onboarding session",
    60,
    "Video, up to 6 people",
    "book.tidewater.example/team/onboarding",
    2,
    false,
  ],
] as const;

function Types() {
  return (
    <>
      <Toolbar>
        <span className="text-xs text-muted-foreground">
          Links people can use to book time with you.
        </span>
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          New meeting type
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Meeting type</Th>
            <Th className="text-right">Length</Th>
            <Th className="@max-2xl:hidden">Where</Th>
            <Th className="@max-4xl:hidden">Link</Th>
            <Th className="text-right @max-2xl:hidden">Booked this month</Th>
            <Th className="text-right">On</Th>
          </>
        }
      >
        {TYPES.map(([name, minutes, where, link, booked, on]) => (
          <Row key={name}>
            <TableCell className="font-medium">{name}</TableCell>
            <TableCell className="text-right tabular-nums">{minutes} min</TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{where}</TableCell>
            <TableCell className="@max-4xl:hidden">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                {link}
                <Copy className="size-3" aria-label="Copy link" />
              </span>
            </TableCell>
            <TableCell className="text-right @max-2xl:hidden">
              <Num>{booked}</Num>
            </TableCell>
            <TableCell className="text-right">
              <Switch size="sm" defaultChecked={on} aria-label={`${name} bookable`} />
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const HOURS = [
  ["Monday", "09:00 to 12:00, 13:00 to 17:00"],
  ["Tuesday", "09:00 to 12:00, 13:00 to 17:00"],
  ["Wednesday", "10:00 to 16:00"],
  ["Thursday", "09:00 to 12:00, 13:00 to 17:00"],
  ["Friday", "09:00 to 13:00"],
  ["Saturday", ""],
  ["Sunday", ""],
] as const;

function Availability() {
  return (
    <div className="grid gap-x-10 gap-y-(--space-6) p-(--space-4) @2xl:grid-cols-[minmax(0,28rem)_minmax(0,20rem)] @max-2xl:p-(--space-3)">
      <section>
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">Weekly hours</h2>
        <ul className="divide-y rounded-lg border text-sm">
          {HOURS.map(([day, hours]) => (
            <li key={day} className="flex items-center gap-3 px-3 py-(--space-2-5)">
              <Switch
                size="sm"
                defaultChecked={Boolean(hours)}
                aria-label={`Available on ${day}`}
              />
              <span className="w-24 font-medium">{day}</span>
              <span className={cn("tabular-nums", !hours && "text-muted-foreground")}>
                {hours || "Not available"}
              </span>
            </li>
          ))}
        </ul>
      </section>
      <section className="text-sm">
        <h2 className="mb-2 text-xs font-medium text-muted-foreground">Rules</h2>
        <dl className="divide-y rounded-lg border">
          {[
            ["Time zone", "Europe/Amsterdam"],
            ["Buffer between meetings", "10 min"],
            ["Earliest booking", "4 hours ahead"],
            ["Furthest booking", "6 weeks ahead"],
            ["Calendars checked", "Work, Personal"],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-3 py-(--space-2-5)">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      </section>
    </div>
  );
}

export default function Booking({ section }: { section: string }) {
  if (section === "types") return <Types />;
  if (section === "availability") return <Availability />;
  return <Calendar />;
}
