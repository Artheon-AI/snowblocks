// PROTOTYPE ONLY. The one timeline of a record: mail, meetings, notes, finished tasks, what other
// blocks did, and every change with who made it. A conversation, a meeting or a note opens where it
// stands, and a change can be taken back on its own.
import { CalendarDays, Check, Mail, NotebookPen, Phone } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { useConnect } from "../connect/mailbox";
import { dayLabel, daysSince, fullDate, timeOf, weekdayOf, whenLabel } from "../dates";
import { Actor, firstName, whoName } from "../marks";
import type { Data, Rec, Who } from "../model";
import { NotePaper } from "../note-paper";
import { RichText } from "../rich-editor";
import { gistOf } from "../values";
import { Back, Run, Sentence } from "./change";
import { Guests } from "./meetings";
import { NoMailbox } from "./no-mailbox";
import { folded, itemsOf, type Item, type ItemKind } from "./timeline";
import { Thread } from "./thread";
import { canRead, isContact, namesOf, partyOf } from "./who";

const FILTERS: [ItemKind, string][] = [
  ["email", "Emails"],
  ["meeting", "Meetings"],
  ["note", "Notes"],
  ["task", "Tasks"],
  ["change", "Changes"],
  ["block", "Other blocks"],
];

/** "Today", "Monday 14 Dec", "9 Nov". */
export const dayHead = (iso: string): string =>
  daysSince(iso) > 1 && daysSince(iso) < 14 ? `${weekdayOf(iso)} ${dayLabel(iso)}` : dayLabel(iso);

export function Filters({
  items,
  value,
  onChange,
  className,
}: {
  items: Item[];
  value: ItemKind | "all";
  onChange: (kind: ItemKind | "all") => void;
  className?: string;
}) {
  const there = FILTERS.filter(([kind]) => items.some((item) => item.kind === kind));
  if (there.length < 2) return null;
  return (
    <div role="group" aria-label="What shows" className={cn("flex flex-wrap gap-0.5", className)}>
      {([["all", "All"], ...there] as [ItemKind | "all", string][]).map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={value === id}
          onClick={() => onChange(id)}
          className={cn(
            "h-(--ctl-xs) rounded-md px-2 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
            value === id && "bg-(--wash-on) font-medium text-foreground",
          )}
        >
          {name}
        </button>
      ))}
    </div>
  );
}

export function Activity({
  data,
  rec,
  limit,
  onLog,
}: {
  data: Data;
  rec: Rec;
  /** Only the newest, without the filters. */
  limit?: number;
  onLog?: () => void;
}) {
  const connect = useConnect();
  const [filter, setFilter] = useState<ItemKind | "all">("all");
  const [many, setMany] = useState(25);
  const all = useMemo(() => itemsOf(data, rec, true), [data, rec]);
  const fitting = useMemo(
    () => folded(filter === "all" ? all : all.filter((item) => item.kind === filter)),
    [all, filter],
  );
  const items = fitting.slice(0, limit ?? many);
  const whole = limit === undefined;
  const older = fitting.length - items.length;
  return (
    <div className="flex flex-col">
      {whole && connect && <NoMailbox line {...(onLog ? { onLog } : {})} />}
      {whole && (
        <Filters items={all} value={filter} onChange={setFilter} className="-mx-2 pb-(--space-4)" />
      )}
      {items.length === 0 && <p className="py-(--space-3) text-text-2">Nothing here yet.</p>}
      <ol className="flex flex-col">
        {items.map((item, index) => {
          const day = item.at.slice(0, 10);
          const head = whole && items[index - 1]?.at.slice(0, 10) !== day;
          const next = items[index + 1];
          return (
            <li key={item.id}>
              {head && (
                <h4
                  title={fullDate(day)}
                  className={cn(
                    "pb-(--space-2) text-xs font-medium text-text-3",
                    index > 0 && "pt-(--space-2)",
                  )}
                >
                  {dayHead(day)}
                </h4>
              )}
              <ItemLine
                data={data}
                rec={rec}
                item={item}
                when={whole ? "time" : "day"}
                brief={!whole}
                line={next !== undefined && (!whole || next.at.slice(0, 10) === day)}
              />
            </li>
          );
        })}
      </ol>
      {whole && older > 0 && (
        <button
          type="button"
          onClick={() => setMany(many + 40)}
          className="self-start rounded-sm py-1 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show older, {older} more
        </button>
      )}
    </div>
  );
}

function ItemLine({
  data,
  rec,
  item,
  when,
  line,
  brief,
}: {
  data: Data;
  rec: Rec;
  item: Item;
  /** Only its title, where something else on the page has more. */
  brief: boolean;
  /** Under the heading of a day only the time is still to say. */
  when: "time" | "day";
  line: boolean;
}) {
  const [open, setOpen] = useState(false);
  const { mark, head, title, text, inside, end } = partsOf(data, rec, item, () => setOpen(false));
  const time = when === "day" || item.at.length > 16 ? whenLabel(item.at) : (timeOf(item.at) ?? "");
  return (
    <div className="group/item relative flex gap-(--space-3) pb-(--space-3-5)">
      {/* The line that joins them, behind the marks. */}
      {line && (
        <span
          aria-hidden
          className="absolute top-6 bottom-0 left-2.5 w-px -translate-x-1/2 bg-hair"
        />
      )}
      {mark}
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="flex min-h-5 items-baseline gap-2">
          <div className="min-w-0 flex-1 text-pretty text-text-2 [&_b]:font-medium [&_b]:text-foreground">
            {head}
          </div>
          {end}
          <time
            dateTime={item.at}
            title={fullDate(item.at)}
            className="shrink-0 text-xs text-text-3 tabular-nums"
          >
            {time}
          </time>
        </div>
        {title !== undefined && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="-mx-2 flex min-w-0 flex-col rounded-md px-2 py-1 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className={brief ? "text-foreground" : "font-medium"}>{title}</span>
            {!open && !brief && text && (
              <span className="line-clamp-2 text-pretty text-text-2">{text}</span>
            )}
          </button>
        )}
        {open && inside && (
          <div className="@container pt-(--space-1-5) pb-(--space-2)">{inside}</div>
        )}
      </div>
    </div>
  );
}

type Parts = {
  mark: ReactNode;
  head: ReactNode;
  title?: string;
  text?: string;
  /** The whole of it, once it is opened. */
  inside?: ReactNode;
  end?: ReactNode;
};

function partsOf(data: Data, rec: Rec, item: Item, close: () => void): Parts {
  switch (item.kind) {
    case "email": {
      const [mail] = item.thread;
      if (!mail) return { mark: null, head: null };
      const from = partyOf(data, mail.from);
      return {
        mark: <Badge who={from} icon={<Mail />} />,
        head: (
          <>
            <b>{from.name}</b> {item.thread.length > 1 ? "answered" : "wrote to"}{" "}
            {namesOf(data, mail.to)}
            {item.thread.length > 1 && (
              <span className="text-text-3">, {item.thread.length} emails</span>
            )}
          </>
        ),
        title: mail.subject,
        text: canRead(mail)
          ? gistOf(mail.body)
          : `Only ${firstName(mail.mailbox)} can read this email.`,
        inside: <Thread data={data} rec={rec} thread={item.thread} />,
      };
    }
    case "meeting": {
      const { meeting } = item;
      const team = meeting.with.filter((who) => !isContact(who));
      const [first = ""] = team;
      const others = meeting.with.filter((who) => who !== first);
      const notes = Object.values(data.notes).filter((note) => note.meeting === meeting.id);
      return {
        mark: (
          <Badge
            who={partyOf(data, first)}
            icon={meeting.logged === "call" ? <Phone /> : <CalendarDays />}
          />
        ),
        head: (
          <>
            <b>{partyOf(data, first).name}</b> {meeting.logged === "call" ? "spoke with" : "met"}{" "}
            {namesOf(data, others) || "them"}
          </>
        ),
        title: meeting.title,
        text: meeting.summary
          ? gistOf(meeting.summary)
          : `${String(meeting.minutes)} minutes, ${meeting.place.toLowerCase()}`,
        inside: (
          <div className="flex flex-col gap-(--space-3)">
            <span className="text-text-3">
              {meeting.minutes} minutes, {meeting.place.toLowerCase()}
            </span>
            {meeting.summary && <RichText body={meeting.summary} className="max-w-prose" />}
            <Guests data={data} meeting={meeting} />
            {notes.map((note) => (
              <NotePaper key={note.id} note={note} />
            ))}
          </div>
        ),
      };
    }
    case "note": {
      const { note } = item;
      const list = note.list ? data.lists[note.list]?.name : undefined;
      return {
        mark: <Badge who={note.by} icon={<NotebookPen />} />,
        head: (
          <>
            <b>{whoName(note.by)}</b> wrote a note{list && ` in ${list}`}
          </>
        ),
        title: note.title || "Untitled",
        text: gistOf(note.body) || "Empty",
        inside: <NotePaper note={note} onGone={close} />,
      };
    }
    case "task": {
      const owner = partyOf(data, item.task.owner);
      return {
        mark: <Badge who={owner} icon={<Check />} />,
        head: (
          <>
            <b>{owner.name}</b> finished <span className="text-foreground">{item.task.title}</span>
          </>
        ),
      };
    }
    case "block":
      return {
        mark: <Actor who={item.entry.who} />,
        head: <Sentence data={data} rec={rec} entry={item.entry} />,
      };
    case "change": {
      const [entry] = item.entries;
      if (!entry) return { mark: null, head: null };
      if (item.entries.length > 1)
        return {
          mark: <Actor who={entry.who} />,
          head: <Run data={data} rec={rec} entries={item.entries} />,
        };
      return {
        mark: <Actor who={entry.who} />,
        head: <Sentence data={data} rec={rec} entry={entry} />,
        end: <Back data={data} entry={entry} />,
      };
    }
  }
}

/** Whoever did it, with a small sign of what it was. */
function Badge({ who, icon }: { who: Who; icon: ReactNode }) {
  return (
    <span className="relative size-5 shrink-0">
      <Actor who={who} />
      <span
        aria-hidden
        className="absolute -right-1.5 -bottom-1 grid size-3.5 place-items-center rounded-full bg-panel text-icon [&_svg]:size-2.5"
      >
        {icon}
      </span>
    </span>
  );
}
