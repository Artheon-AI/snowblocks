// PROTOTYPE ONLY. The meetings of a record: what is coming, then what was said.
import { useConnect } from "../connect/mailbox";
import { dayAndTime, NOW } from "../dates";
import { around } from "../derive";
import { Actor, RecordLink } from "../marks";
import type { Data, Meeting, Rec } from "../model";
import { openRecord } from "../../../nav";
import { findRecord } from "../../../data";
import { useProto } from "../../../state";
import { Button } from "../../../ui/button";
import { partyOf } from "./activity";

function One({ data, meeting }: { data: Data; meeting: Meeting }) {
  const ws = useProto((s) => s.ws);
  const booking = meeting.booking ? findRecord(ws, meeting.booking) : undefined;
  return (
    <li className="flex gap-(--space-4) border-b border-hair py-(--space-3) @max-lg:flex-col @max-lg:gap-1">
      <div className="w-32 shrink-0 text-text-2 tabular-nums">
        {dayAndTime(meeting.start)}
        <span className="block text-xs text-text-3">
          {meeting.minutes} minutes, {meeting.place.toLowerCase()}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <p className="font-medium">{meeting.title}</p>
        {meeting.summary && (
          <p className="max-w-prose leading-relaxed text-pretty text-text-2">{meeting.summary}</p>
        )}
        <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {meeting.with.map((who) =>
            who.includes(":") ? (
              <RecordLink key={who} to={who} />
            ) : (
              <span key={who} className="flex items-center gap-1.5 text-text-2">
                <Actor who={partyOf(data, who)} />
                {partyOf(data, who).name}
              </span>
            ),
          )}
        </p>
      </div>
      {booking && (
        <Button
          variant="outline"
          size="sm"
          className="shrink-0 self-start"
          onClick={() => openRecord(booking.ref)}
        >
          Open in Booking
        </Button>
      )}
    </li>
  );
}

export function Meetings({ data, rec }: { data: Data; rec: Rec }) {
  const connect = useConnect();
  const { meetings } = around(data, rec.ref);
  if (connect)
    return (
      <div className="flex flex-col items-start gap-(--space-3) py-(--space-3)">
        <p className="max-w-prose text-pretty text-text-2">{connect.text}</p>
        {connect.action && (
          <Button variant="outline" onClick={connect.run}>
            {connect.action}
          </Button>
        )}
      </div>
    );
  if (meetings.length === 0)
    return (
      <p className="py-(--space-3) text-text-2">No meetings yet. They come from your calendar.</p>
    );
  const ahead = meetings.filter((meeting) => meeting.start > NOW).reverse();
  const past = meetings.filter((meeting) => meeting.start <= NOW);
  return (
    <div className="flex flex-col gap-(--space-6)">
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
                <One key={meeting.id} data={data} meeting={meeting} />
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}
