// PROTOTYPE ONLY. What to know before a meeting: who comes, what was said last, what is open and
// what is still to do. It stands on the record, and on the day itself as one quiet line that
// opens into it.
import { CalendarDays, ChevronRight, NotebookPen } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { findRecord } from "../../../data";
import { openRecord } from "../../../nav";
import { useProto } from "../../../state";
import { Button } from "../../../ui/button";
import { agoLabel, dayAndTime, daysTo, NOW, timeOf } from "../dates";
import { around, nextStep, openDeals, sortTasks } from "../derive";
import { Actor, OptionMark, RecordLink } from "../marks";
import { recordIn, stageOf, type Data, type Email, type Meeting, type Rec } from "../model";
import { euro, total } from "../schema";
import { TaskLine } from "../task-line";
import { gistOf } from "../values";
import { canRead, isContact, partyOf } from "./who";

/** What is still to come today for a record, or for everybody. */
export const meetingsToday = (meetings: Meeting[]): Meeting[] =>
  meetings
    .filter((meeting) => meeting.start > NOW && daysTo(meeting.start) === 0)
    .sort((a, b) => a.start.localeCompare(b.start));

type Said = { who: string; at: string; text: string; how: string; thread?: string };
/** The last thing somebody said to us: in a meeting, on the phone or in an email. */
export function lastSaid(
  data: Data,
  near: { emails: Email[]; meetings: Meeting[] },
): Said | undefined {
  const mail = near.emails.find(
    (one) => isContact(one.from) && canRead(one) && one.at <= `${NOW}:~`,
  );
  const met = near.meetings.find((one) => one.start <= NOW && one.summary);
  if (met?.summary && (!mail || met.start > mail.at))
    return {
      who: met.with.find(isContact) ?? "",
      at: met.start,
      text: gistOf(met.summary),
      how: met.logged === "call" ? "From the call with" : "From the meeting with",
    };
  return mail
    ? {
        who: mail.from,
        at: mail.at,
        text: gistOf(mail.body),
        how: "",
        thread: mail.thread,
      }
    : undefined;
}

/** "Ines Castell by email, yesterday", or whose notes it is from. */
export function saidBy(data: Data, { who, how, at }: Said): string {
  const { name } = partyOf(data, who);
  return `${how ? `${how} ${name}` : `${name} by email`}, ${agoLabel(at).toLowerCase()}`;
}

const Row = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-(--space-3) py-(--space-2-5) @max-lg:grid-cols-1 @max-lg:gap-1">
    <dt className="text-text-2">{title}</dt>
    <dd className="min-w-0">{children}</dd>
  </div>
);

export function Brief({ data, meeting }: { data: Data; meeting: Meeting }) {
  const guests = meeting.with.filter(isContact).flatMap((ref) => recordIn(data, ref) ?? []);
  const team = meeting.with.filter((who) => !isContact(who));
  const companies = [
    ...new Set(
      [
        ...(meeting.about ?? []).filter((ref) => ref.startsWith("company:")),
        ...guests.map((guest) => String(guest.values.company ?? "")),
      ].filter(Boolean),
    ),
  ];
  const nears = companies.length
    ? companies.map((ref) => around(data, ref))
    : guests.map((guest) => around(data, guest.ref));
  const deals = [
    ...new Map(
      [...companies, ...guests.map((guest) => guest.ref)]
        .flatMap((ref) => openDeals(data, ref))
        .map((deal) => [deal.ref, deal]),
    ).values(),
  ];
  const tasks = sortTasks([
    ...new Map(
      nears
        .flatMap((near) => near.tasks.filter((task) => !task.done))
        .map((task) => [task.id, task]),
    ).values(),
  ]);
  const said = lastSaid(data, {
    emails: nears.flatMap((near) => near.emails).sort((a, b) => b.at.localeCompare(a.at)),
    meetings: nears.flatMap((near) => near.meetings).sort((a, b) => b.start.localeCompare(a.start)),
  });
  return (
    <dl className="@container flex flex-col divide-y divide-hair">
      <Row title="Who comes">
        <ul className="flex flex-col gap-1.5">
          {guests.map((guest) => {
            const { last } = around(data, guest.ref);
            return (
              <li key={guest.ref} className="flex min-w-0 items-baseline gap-2">
                <RecordLink to={guest.ref} className="shrink-0 font-medium" />
                <span className="min-w-0 flex-1 truncate text-text-2">
                  {String(guest.values.title ?? "")}
                </span>
                <span className="shrink-0 text-text-3">
                  {last ? `Last contact ${agoLabel(last).toLowerCase()}` : "Never met"}
                </span>
              </li>
            );
          })}
          <li className="flex flex-wrap gap-x-3 gap-y-1 text-text-2">
            {team.map((who) => (
              <span key={who} className="flex items-center gap-1.5">
                <Actor who={partyOf(data, who)} />
                {partyOf(data, who).name}
              </span>
            ))}
          </li>
        </ul>
      </Row>
      {said && (
        <Row title="Last conversation">
          <p className="max-w-prose text-pretty">{said.text}</p>
          <p className="pt-0.5 text-text-3">{saidBy(data, said)}</p>
        </Row>
      )}
      {deals.length > 0 && (
        <Row title={deals.length === 1 ? "Open deal" : "Open deals"}>
          <ul className="flex flex-col gap-1.5">
            {deals.map((deal) => {
              const stage = stageOf(data, deal.values.stage);
              const step = nextStep(data, deal.ref);
              return (
                <li key={deal.ref} className="flex min-w-0 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <RecordLink to={deal.ref} className="font-medium" />
                    {stage && <OptionMark option={stage} className="shrink-0 text-text-2" />}
                    <span className="ml-auto shrink-0 tabular-nums">
                      {euro(total(deal.values.value))}
                    </span>
                  </span>
                  {!step && <span className="text-text-3">No next step</span>}
                </li>
              );
            })}
          </ul>
        </Row>
      )}
      {tasks.length > 0 && (
        <Row title="To do">
          <ul className="-my-(--space-2) flex flex-col [&>li:last-child]:border-b-0">
            {tasks.slice(0, 4).map((task) => (
              <TaskLine key={task.id} task={task} about={false} />
            ))}
          </ul>
        </Row>
      )}
    </dl>
  );
}

/** "Pilot terms with Ines Castell, 14:30": one line on the day, with the brief inside. */
export function MeetingLine({
  data,
  meeting,
  rec,
  onNotes,
  className,
}: {
  data: Data;
  meeting: Meeting;
  /** The page it stands on. Elsewhere the line says whom it is with. */
  rec?: Rec;
  onNotes?: () => void;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const ws = useProto((s) => s.ws);
  const booking = meeting.booking ? findRecord(ws, meeting.booking) : undefined;
  const company = !rec
    ? recordIn(
        data,
        String(
          meeting.with
            .filter(isContact)
            .map((ref) => recordIn(data, ref)?.values.company)
            .find(Boolean) ?? "",
        ),
      )
    : undefined;
  return (
    <section
      aria-label={`Today: ${meeting.title}`}
      className={cn("@container rounded-lg border border-hair bg-(--wash)", className)}
    >
      <div className="flex min-h-(--ctl-lg) items-center gap-2 pr-1.5 pl-3">
        <CalendarDays className="size-4 shrink-0 text-icon" aria-hidden />
        <p className="min-w-0 flex-1 truncate">
          <span className="font-medium tabular-nums">Today {timeOf(meeting.start)}</span>
          <span className="pl-2 text-text-2">{meeting.title}</span>
          {company && !meeting.title.includes(company.name) && (
            <span className="text-text-3">, {company.name}</span>
          )}
        </p>
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="aria-expanded:bg-transparent"
        >
          Brief
          <ChevronRight className={cn(open && "rotate-90")} />
        </Button>
      </div>
      {open && (
        <div className="border-t border-hair px-3 pb-(--space-2)">
          <Brief data={data} meeting={meeting} />
          <div className="flex flex-wrap items-center gap-1.5 border-t border-hair pt-(--space-2)">
            <span className="min-w-0 flex-1 truncate text-text-3">
              {dayAndTime(meeting.start)}, {meeting.minutes} minutes, {meeting.place.toLowerCase()}
            </span>
            {booking && (
              <Button variant="ghost" size="sm" onClick={() => openRecord(booking.ref)}>
                Open in Booking
              </Button>
            )}
            {onNotes && (
              <Button data-changes variant="outline" size="sm" onClick={onNotes}>
                <NotebookPen data-icon="inline-start" />
                Take notes
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
