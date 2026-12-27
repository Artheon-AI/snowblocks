// PROTOTYPE ONLY. The meetings and calls of a record: what is coming with its brief, then what
// was said. They come from a calendar or were written down by hand.
import { ChevronRight, NotebookPen, Phone, PhoneCall, Trash2 } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { findRecord } from "../../../data";
import { openRecord } from "../../../nav";
import { useProto } from "../../../state";
import { Button } from "../../../ui/button";
import { told } from "../actions";
import { useConnect } from "../connect/mailbox";
import { dayAndTime, daysTo, fullDate, NOW } from "../dates";
import { around } from "../derive";
import { Actor, RecordLink } from "../marks";
import { deleteMeeting, setMeeting, type Data, type Meeting, type Rec } from "../model";
import { RichEditor } from "../rich-editor";
import { Brief } from "./brief";
import { LogCall } from "./log-call";
import { NoMailbox } from "./no-mailbox";
import { NoteItem, noteFor } from "./notes";
import { isContact, partyOf } from "./who";

export function Guests({ data, meeting }: { data: Data; meeting: Meeting }) {
  return (
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
      {meeting.with.map((who) =>
        isContact(who) ? (
          <RecordLink key={who} to={who} />
        ) : (
          <span key={who} className="flex items-center gap-1.5 text-text-2">
            <Actor who={partyOf(data, who)} />
            {partyOf(data, who).name}
          </span>
        ),
      )}
    </p>
  );
}

function One({ data, rec, meeting }: { data: Data; rec: Rec; meeting: Meeting }) {
  const ws = useProto((s) => s.ws);
  const ahead = meeting.start > NOW;
  const [brief, setBrief] = useState(ahead && daysTo(meeting.start) <= 1);
  const booking = meeting.booking ? findRecord(ws, meeting.booking) : undefined;
  const notes = Object.values(data.notes).filter((note) => note.meeting === meeting.id);
  return (
    <li className="group/meet flex gap-(--space-4) border-b border-hair py-(--space-3) @max-lg:flex-col @max-lg:gap-1">
      <div className="w-32 shrink-0 text-text-2 @max-lg:w-auto">
        <span className="tabular-nums" title={fullDate(meeting.start)}>
          {dayAndTime(meeting.start)}
        </span>
        <span className="block text-xs text-text-3">
          {meeting.minutes} minutes, {meeting.place.toLowerCase()}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-h-6 items-start gap-2">
          <p className="flex min-w-0 flex-1 items-baseline gap-1.5 font-medium">
            {meeting.logged === "call" && (
              <Phone className="size-3.5 shrink-0 self-center text-icon" aria-label="Call" />
            )}
            <span className="min-w-0 text-pretty">{meeting.title}</span>
          </p>
          {meeting.logged && (
            <Button
              data-changes
              variant="ghost"
              size="icon-xs"
              aria-label={`Delete ${meeting.title}`}
              title="Delete"
              className="opacity-0 group-hover/meet:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100"
              onClick={() => told(`${meeting.title} is deleted`, deleteMeeting(meeting.id))}
            >
              <Trash2 />
            </Button>
          )}
          {notes.length === 0 && (
            <Button
              data-changes
              variant="ghost"
              size="xs"
              className={cn(
                "font-normal text-text-2",
                !ahead &&
                  "opacity-0 group-hover/meet:opacity-100 focus-visible:opacity-100 pointer-coarse:opacity-100",
              )}
              onClick={() => noteFor(rec, meeting)}
            >
              <NotebookPen />
              {ahead ? "Take notes" : "Add notes"}
            </Button>
          )}
          {booking && (
            <Button
              variant="ghost"
              size="xs"
              className="font-normal text-text-2"
              onClick={() => openRecord(booking.ref)}
            >
              Open in Booking
            </Button>
          )}
        </div>
        {!ahead && (meeting.summary !== undefined || meeting.logged) && (
          <RichEditor
            value={meeting.summary ?? ""}
            label={`What was said in ${meeting.title}`}
            placeholder="What was said"
            className="max-w-prose"
            onLeave={(summary) => {
              if (summary !== (meeting.summary ?? "")) setMeeting(meeting.id, { summary });
            }}
          />
        )}
        {ahead ? (
          <div className="flex flex-col">
            <button
              type="button"
              aria-expanded={brief}
              onClick={() => setBrief(!brief)}
              className="flex h-(--ctl-xs) items-center gap-1 self-start rounded-md text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ChevronRight
                className={cn("size-3.5 text-icon", brief && "rotate-90")}
                aria-hidden
              />
              Brief
            </button>
            {brief && <Brief data={data} meeting={meeting} />}
          </div>
        ) : (
          <Guests data={data} meeting={meeting} />
        )}
        {notes.length > 0 && (
          <div className="divide-y divide-hair border-t border-hair">
            {notes.map((note) => (
              <NoteItem key={note.id} note={note} />
            ))}
          </div>
        )}
      </div>
    </li>
  );
}

export function Meetings({
  data,
  rec,
  logging,
  onLogging,
}: {
  data: Data;
  rec: Rec;
  logging: boolean;
  onLogging: (on: boolean) => void;
}) {
  const connect = useConnect();
  const { meetings } = around(data, rec.ref);
  const ahead = meetings.filter((meeting) => meeting.start > NOW).reverse();
  const past = meetings.filter((meeting) => meeting.start <= NOW);
  if (connect && meetings.length === 0 && !logging)
    return <NoMailbox onLog={() => onLogging(true)} />;
  return (
    <div className="flex flex-col gap-(--space-6)">
      {logging ? (
        <LogCall data={data} rec={rec} close={() => onLogging(false)} />
      ) : (
        <div className="flex items-center justify-between">
          <span className="text-text-2">
            {meetings.length === 0
              ? "No meetings yet"
              : [
                  ahead.length && `${String(ahead.length)} coming up`,
                  past.length && `${String(past.length)} past`,
                ]
                  .filter(Boolean)
                  .join(", ")}
          </span>
          <Button data-changes variant="outline" size="sm" onClick={() => onLogging(true)}>
            <PhoneCall data-icon="inline-start" />
            Log a call
          </Button>
        </div>
      )}
      {(
        [
          ["Coming up", ahead],
          ["Past", past],
        ] as const
      ).map(([name, list]) =>
        list.length > 0 ? (
          <section key={name} aria-label={name}>
            <h3 className="pb-(--space-2) font-semibold">{name}</h3>
            <ul className="border-t border-hair">
              {list.map((meeting) => (
                <One key={meeting.id} data={data} rec={rec} meeting={meeting} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {connect && <NoMailbox line />}
    </div>
  );
}
