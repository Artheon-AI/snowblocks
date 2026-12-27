// PROTOTYPE ONLY. The one timeline of a record: mail, meetings, notes, finished tasks and every
// change with who made it. A change of a field can be taken back on its own.
import { CalendarDays, Check, Mail, NotebookPen, Undo2 } from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { PEOPLE } from "../../../data";
import { dayAndTime, fullDate, NOW, periodOf, whenLabel } from "../dates";
import { around } from "../derive";
import { Actor, firstName, RecordLink, whoName } from "../marks";
import {
  recordIn,
  undoEntry,
  type Data,
  type Email,
  type Entry,
  type Meeting,
  type Note,
  type Rec,
  type Task,
  type Who,
} from "../model";
import { fieldAt } from "../schema";
import { textOf } from "../values";

type Item =
  | { kind: "email"; at: string; id: string; email: Email }
  | { kind: "meeting"; at: string; id: string; meeting: Meeting }
  | { kind: "note"; at: string; id: string; note: Note }
  | { kind: "task"; at: string; id: string; task: Task }
  | { kind: "change"; at: string; id: string; entry: Entry };

const FILTERS = [
  ["all", "All"],
  ["email", "Emails"],
  ["meeting", "Meetings"],
  ["note", "Notes"],
  ["change", "Changes"],
] as const;
type Filter = (typeof FILTERS)[number][0];

/** A member by username or a contact by ref, as someone who does things. */
export const partyOf = (data: Data, who: string): Who => ({
  type: "person",
  name: PEOPLE.find((person) => person.id === who)?.name ?? recordIn(data, who)?.name ?? who,
});

export function itemsOf(data: Data, rec: Rec): Item[] {
  const near = around(data, rec.ref);
  return [
    ...near.emails.map((email): Item => ({ kind: "email", at: email.at, id: email.id, email })),
    ...near.meetings
      .filter((meeting) => meeting.start <= NOW)
      .map((meeting): Item => ({ kind: "meeting", at: meeting.start, id: meeting.id, meeting })),
    ...near.notes.map((note): Item => ({ kind: "note", at: note.created, id: note.id, note })),
    ...near.tasks.flatMap((task): Item[] =>
      task.done ? [{ kind: "task", at: task.done, id: `${task.id}-done`, task }] : [],
    ),
    ...near.history.map((entry): Item => ({ kind: "change", at: entry.at, id: entry.id, entry })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

export function Activity({
  data,
  rec,
  limit,
  onTab,
}: {
  data: Data;
  rec: Rec;
  /** Only the newest, without the filters. */
  limit?: number;
  onTab: (tab: string) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const [many, setMany] = useState(40);
  const all = useMemo(() => itemsOf(data, rec), [data, rec]);
  const fitting = filter === "all" ? all : all.filter((item) => item.kind === filter);
  const items = fitting.slice(0, limit ?? many);
  return (
    <div className="flex flex-col">
      {limit === undefined && (
        <div
          role="group"
          aria-label="What shows"
          className="-mx-2 flex flex-wrap gap-0.5 pb-(--space-2)"
        >
          {FILTERS.map(([id, name]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              onClick={() => setFilter(id)}
              className={cn(
                "h-6 rounded-md px-2 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                filter === id && "bg-(--wash-on) font-medium text-foreground",
              )}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      {items.length === 0 && <p className="py-(--space-3) text-text-2">Nothing here yet.</p>}
      <ol className="flex flex-col">
        {items.map((item, index) => {
          const now = periodOf(item.at);
          const before = items[index - 1];
          const head = limit === undefined && (!before || periodOf(before.at) !== now);
          const last = index === items.length - 1 || periodOf(items[index + 1]?.at ?? "0") !== now;
          return (
            <li key={item.id}>
              {head && (
                <h4
                  className={cn(
                    "pb-(--space-2) text-xs font-medium text-faint",
                    index > 0 && "pt-(--space-3)",
                  )}
                >
                  {now}
                </h4>
              )}
              <ItemLine
                data={data}
                rec={rec}
                item={item}
                onTab={onTab}
                line={!last || (limit !== undefined && index < items.length - 1)}
              />
            </li>
          );
        })}
      </ol>
      {limit === undefined && fitting.length > many && (
        <button
          type="button"
          onClick={() => setMany(many + 60)}
          className="self-start rounded-sm py-1 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
        >
          Show older
        </button>
      )}
    </div>
  );
}

function ItemLine({
  data,
  rec,
  item,
  onTab,
  line,
}: {
  data: Data;
  rec: Rec;
  item: Item;
  onTab: (tab: string) => void;
  line: boolean;
}) {
  const frame = (
    mark: ReactNode,
    head: ReactNode,
    body?: ReactNode,
    open?: () => void,
    end?: ReactNode,
  ) => (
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
          <p className="min-w-0 flex-1 text-text-2 [&_b]:font-medium [&_b]:text-foreground">
            {head}
          </p>
          {end}
          <time
            dateTime={item.at}
            title={fullDate(item.at)}
            className="shrink-0 text-xs text-text-3 tabular-nums"
          >
            {whenLabel(item.at)}
          </time>
        </div>
        {body &&
          (open ? (
            <button
              type="button"
              onClick={open}
              className="-mx-2 flex flex-col rounded-md px-2 py-1 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
            >
              {body}
            </button>
          ) : (
            body
          ))}
      </div>
    </div>
  );
  const excerpt = (title: string, text: string) => (
    <>
      <span className="font-medium">{title}</span>
      <span className="line-clamp-2 text-pretty text-text-2">
        {text.replace(/^(Hi|Hello|Dear|Morning)[^\n]*\n+/, "").replaceAll("\n", " ")}
      </span>
    </>
  );
  // On a company, say which of its contacts or deals it is about.
  const other = (ref: string | undefined) => (ref && ref !== rec.ref ? ref : undefined);
  switch (item.kind) {
    case "email": {
      const { email } = item;
      const from = partyOf(data, email.from);
      return frame(
        <Badge who={from} icon={<Mail />} />,
        <>
          <b>{from.name}</b> wrote to{" "}
          {email.to.map((to) => partyOf(data, to).name.split(" ")[0]).join(" and ")}
        </>,
        excerpt(
          email.subject,
          canRead(email) ? email.body : `Only ${firstName(email.mailbox)} can read this email.`,
        ),
        () => onTab("emails"),
      );
    }
    case "meeting": {
      const { meeting } = item;
      const [first, ...rest] = meeting.with;
      return frame(
        <Badge who={partyOf(data, first ?? "")} icon={<CalendarDays />} />,
        <>
          <b>{partyOf(data, first ?? "").name}</b> met{" "}
          {rest.map((who) => partyOf(data, who).name.split(" ")[0]).join(", ") || "them"}
        </>,
        excerpt(
          meeting.title,
          meeting.summary ?? `${dayAndTime(meeting.start)}, ${String(meeting.minutes)} minutes`,
        ),
        () => onTab("meetings"),
      );
    }
    case "note": {
      const { note } = item;
      const list = note.list ? data.lists[note.list]?.name : undefined;
      return frame(
        <Badge who={note.by} icon={<NotebookPen />} />,
        <>
          <b>{whoName(note.by)}</b> wrote a note{list && ` in ${list}`}
        </>,
        excerpt(note.title || "Untitled", note.body || "Empty"),
        () => onTab("notes"),
      );
    }
    case "task":
      return frame(
        <Badge who={partyOf(data, item.task.owner)} icon={<Check />} />,
        <>
          <b>{partyOf(data, item.task.owner).name}</b> finished{" "}
          <span className="text-foreground">{item.task.title}</span>
        </>,
      );
    case "change": {
      const { entry } = item;
      const ref = other(entry.ref);
      const about = ref && !entry.text?.includes(recordIn(data, ref)?.name ?? "") ? ref : undefined;
      const takeBack = entry.what === "changed" && !entry.undone && entry.field;
      return frame(
        <Actor who={entry.who} />,
        <span className={cn(entry.undone && "line-through")}>
          <b>{whoName(entry.who)}</b> {sentence(data, entry)}
          {about && (
            <>
              {" "}
              {entry.what === "changed" ? "of " : entry.what === "block" ? "for " : ""}
              <RecordLink
                to={about}
                mark={false}
                className="inline align-baseline text-foreground"
              />
            </>
          )}
        </span>,
        undefined,
        undefined,
        takeBack ? (
          <button
            type="button"
            onClick={() => undoEntry(entry.id)}
            className="flex shrink-0 items-center gap-1 rounded-sm text-xs text-text-2 opacity-0 outline-none group-hover/item:opacity-100 hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Undo2 className="size-3" />
            Undo
          </button>
        ) : undefined,
      );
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

/** Your own mail, and what somebody shared. */
export const canRead = (email: Email): boolean =>
  email.mailbox === "mara" || email.shared === "all";

function sentence(data: Data, entry: Entry): ReactNode {
  const rec = data.records[entry.ref];
  switch (entry.what) {
    case "created":
      return entry.who.type === "block"
        ? "added it"
        : entry.who.type === "import"
          ? "brought it in"
          : "added it";
    case "deleted":
      return "moved it to the trash";
    case "restored":
      return "brought it back from the trash";
    case "merged":
      return `merged ${entry.text ?? "another record"} into it`;
    case "listed":
      return `added it to ${entry.text ?? "a list"}`;
    case "unlisted":
      return `took it out of ${entry.text ?? "a list"}`;
    case "block":
      return entry.text;
    case "changed": {
      const field = rec && entry.field ? fieldAt(data, rec.kind, entry.field) : undefined;
      if (!field) return "changed a field";
      const [from, to] = [textOf(data, field, entry.from), textOf(data, field, entry.to)];
      const name = field.name.toLowerCase();
      if (!to) return `emptied the ${name}`;
      return (
        <>
          {entry.field === "stage"
            ? "moved the stage"
            : from
              ? `changed the ${name}`
              : `set the ${name}`}
          {from && ` from ${from}`} to <span className="text-foreground">{to}</span>
        </>
      );
    }
  }
}
