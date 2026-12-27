// PROTOTYPE ONLY. The conversation with a contact or a company as the heart of its page: mail,
// calls, meetings and notes from the oldest to the newest, each read where it stands, and under
// them the box that answers. Small changes stay in between as one quiet line.
import {
  CalendarDays,
  Check,
  ChevronDown,
  Mail,
  NotebookPen,
  Phone,
  PhoneCall,
  Reply,
  X,
} from "lucide-react";
import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { useConnect } from "../connect/mailbox";
import { fullDate, timeOf, whenLabel } from "../dates";
import { around } from "../derive";
import { Actor, whoName } from "../marks";
import {
  addNote,
  deleteNote,
  MY_ID,
  setMeeting,
  type Data,
  type Email,
  type Meeting,
  type Note,
  type Rec,
} from "../model";
import { NotePaper } from "../note-paper";
import { RichEditor, RichText } from "../rich-editor";
import { gistOf } from "../values";
import { dayHead, Filters } from "./activity";
import { MeetingLine, meetingsToday } from "./brief";
import { Back, Run, Sentence } from "./change";
import { Compose } from "./compose";
import { FileChips } from "./file-look";
import { LogCall } from "./log-call";
import { Guests } from "./meetings";
import { NoMailbox } from "./no-mailbox";
import { fromList, isFresh, noteFor } from "./notes";
import { Asked, Locked, Sharing } from "./thread";
import { folded, itemsOf, type Item, type ItemKind } from "./timeline";
import { canRead, isContact, namesOf, nearestOf, partyOf, threadsOf } from "./who";

/** What the box under the conversation is open for. */
export type Writing = { what: "email" | "note" | "call"; thread?: string | undefined };

export function Conversation({
  data,
  rec,
  writing,
  onWriting,
  filter,
  onFilter,
}: {
  data: Data;
  rec: Rec;
  writing: Writing | null;
  onWriting: (writing: Writing | null) => void;
  filter: ItemKind | "all";
  onFilter: (filter: ItemKind | "all") => void;
}) {
  const connect = useConnect();
  const [many, setMany] = useState(20);
  const all = useMemo(() => itemsOf(data, rec, false), [data, rec]);
  const fitting = useMemo(
    () => folded(filter === "all" ? all : all.filter((item) => item.kind === filter)),
    [all, filter],
  );
  const items = fitting.slice(0, many).reverse();
  const older = fitting.length - items.length;
  const said = all.some((item) => item.kind !== "change");
  const [today] = meetingsToday(around(data, rec.ref).meetings);
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-col gap-(--space-2) border-b border-hair px-(--space-5) py-(--space-2) empty:hidden @max-xl:px-(--space-4)">
        {today && (
          <MeetingLine
            data={data}
            meeting={today}
            rec={rec}
            onNotes={() => noteFor(rec, today)}
            className="max-h-[46vh] overflow-y-auto"
          />
        )}
        <Filters
          items={all}
          value={filter}
          onChange={onFilter}
          className="no-scrollbar -mx-2 flex-nowrap overflow-x-auto [&>button]:shrink-0"
        />
      </div>
      {/* Turned around, so that it starts at its end and stays there when something is added. */}
      <div className="relative flex min-h-0 flex-1 flex-col-reverse overflow-y-auto">
        <div className="mx-auto flex w-full max-w-3xl flex-col px-(--space-5) py-(--space-5) @max-xl:px-(--space-4)">
          {older > 0 && (
            <button
              type="button"
              onClick={() => setMany(many + 30)}
              className="self-center rounded-md px-2 py-1 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Show older, {older} more
            </button>
          )}
          {!said && connect ? (
            <NoMailbox onLog={() => onWriting({ what: "call" })} />
          ) : (
            !said && (
              <p className="py-(--space-6) text-center text-text-2">
                Nothing was said yet. Write the first email, or log a call.
              </p>
            )
          )}
          <ol className="flex flex-col gap-(--space-3)">
            {items.map((item, index) => {
              const day = item.at.slice(0, 10);
              return (
                <li key={item.id} className="flex min-w-0 flex-col gap-(--space-3)">
                  {items[index - 1]?.at.slice(0, 10) !== day && (
                    <h4
                      title={fullDate(day)}
                      className="flex items-center gap-(--space-3) pt-(--space-2) text-xs font-medium text-text-3 before:h-px before:flex-1 before:bg-hair after:h-px after:flex-1 after:bg-hair"
                    >
                      {dayHead(day)}
                    </h4>
                  )}
                  <One
                    data={data}
                    rec={rec}
                    item={item}
                    recent={index >= items.length - 6}
                    onReply={(thread) => onWriting({ what: "email", thread })}
                  />
                </li>
              );
            })}
          </ol>
        </div>
      </div>
      <Box data={data} rec={rec} writing={writing} onWriting={onWriting} />
    </div>
  );
}

// ---------------------------------------------------------------- what was said

const timeText = (at: string) => (at.length > 16 ? whenLabel(at) : (timeOf(at) ?? ""));

function One({
  data,
  rec,
  item,
  recent,
  onReply,
}: {
  data: Data;
  rec: Rec;
  item: Item;
  recent: boolean;
  onReply: (thread: string) => void;
}) {
  switch (item.kind) {
    case "email":
      return item.thread[0] ? (
        <Letter data={data} rec={rec} mail={item.thread[0]} recent={recent} onReply={onReply} />
      ) : null;
    case "meeting":
      return <Met data={data} meeting={item.meeting} />;
    case "note":
      return <Written note={item.note} />;
    case "task":
      return (
        <Quiet at={item.at} mark={<Check className="size-3.5 text-mark-green" aria-hidden />}>
          <b>{partyOf(data, item.task.owner).name}</b> finished {item.task.title}
        </Quiet>
      );
    case "block":
      return (
        <Quiet at={item.at} mark={<Actor who={item.entry.who} />}>
          <Sentence data={data} rec={rec} entry={item.entry} />
        </Quiet>
      );
    case "change": {
      const [entry] = item.entries;
      if (!entry) return null;
      return (
        <Quiet
          at={item.at}
          mark={<Actor who={entry.who} />}
          end={item.entries.length === 1 && <Back data={data} entry={entry} />}
        >
          {item.entries.length > 1 ? (
            <Run data={data} rec={rec} entries={item.entries} />
          ) : (
            <Sentence data={data} rec={rec} entry={entry} />
          )}
        </Quiet>
      );
    }
  }
}

function Quiet({
  at,
  mark,
  end,
  children,
}: {
  at: string;
  mark: ReactNode;
  end?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="group/item flex min-w-0 items-start gap-2 text-text-2 [&_b]:font-medium [&_b]:text-foreground">
      <span className="grid size-5 shrink-0 place-items-center">{mark}</span>
      <div className="min-w-0 flex-1 text-pretty">{children}</div>
      {end}
      <time
        dateTime={at}
        title={fullDate(at)}
        className="shrink-0 text-xs text-text-3 tabular-nums"
      >
        {timeText(at)}
      </time>
    </div>
  );
}

const CARD = "min-w-0 rounded-xl border px-(--space-4) py-(--space-3)";

/** One email. Yours and your colleagues' stand to the right, theirs to the left. */
function Letter({
  data,
  rec,
  mail,
  recent,
  onReply,
}: {
  data: Data;
  rec: Rec;
  mail: Email;
  recent: boolean;
  onReply: (thread: string) => void;
}) {
  const long = mail.body.length > 520;
  const [whole, setWhole] = useState(recent || !long);
  const theirs = isContact(mail.from);
  const thread = Object.values(data.emails)
    .filter((one) => one.thread === mail.thread)
    .sort((a, b) => b.at.localeCompare(a.at));
  const newest = thread[0]?.id === mail.id;
  const readable = canRead(mail);
  return (
    <article
      aria-label={mail.subject}
      className={cn(
        "group/mail flex min-w-0 gap-2",
        theirs ? "pr-10 @max-lg:pr-0" : "pl-10 @max-lg:pl-6",
      )}
    >
      {theirs && (
        <span className="pt-(--space-3)">
          <Actor who={partyOf(data, mail.from)} />
        </span>
      )}
      <div
        className={cn(
          CARD,
          "flex flex-1 flex-col gap-(--space-2)",
          theirs ? "border-hair-2 bg-card shadow-(--sh-card)" : "border-transparent bg-(--wash)",
        )}
      >
        <div className="flex min-h-5 items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-text-2">
            <b className="font-medium text-foreground">{partyOf(data, mail.from).name}</b> to{" "}
            {namesOf(data, mail.to)}
            {mail.cc?.length ? `, cc ${namesOf(data, mail.cc)}` : ""}
          </p>
          <time
            dateTime={mail.at}
            title={fullDate(mail.at)}
            className="shrink-0 text-xs text-text-3 tabular-nums"
          >
            {timeText(mail.at)}
          </time>
        </div>
        <p className="flex min-w-0 items-center gap-1.5 font-medium">
          <Mail className="size-3.5 shrink-0 text-icon" aria-hidden />
          <span className="min-w-0 text-pretty">{mail.subject}</span>
        </p>
        {readable ? (
          <>
            {whole ? (
              <RichText body={mail.body} className="max-w-prose" />
            ) : (
              <button
                type="button"
                onClick={() => setWhole(true)}
                className="line-clamp-3 rounded-sm text-left text-pretty text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {gistOf(mail.body)}
              </button>
            )}
            <FileChips files={mail.files ?? []} />
          </>
        ) : (
          <Locked thread={[mail]} />
        )}
        {newest && <Asked thread={thread} />}
        {newest && readable && (
          <div className="-mb-1 flex items-center gap-1 pt-1">
            <Button
              variant="ghost"
              size="xs"
              className="-ml-2 text-text-2"
              onClick={() => onReply(mail.thread)}
            >
              <Reply />
              Reply
            </Button>
            {mail.mailbox === MY_ID && (
              <span className="-mr-2 ml-auto">
                <Sharing data={data} thread={thread} rec={rec} />
              </span>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

function Met({ data, meeting }: { data: Data; meeting: Meeting }) {
  const call = meeting.logged === "call";
  return (
    <article aria-label={meeting.title} className="flex min-w-0 gap-2">
      <span className="grid size-5 shrink-0 translate-y-(--space-3) place-items-center text-icon [&_svg]:size-4">
        {call ? <Phone aria-label="Call" /> : <CalendarDays aria-label="Meeting" />}
      </span>
      <div className={cn(CARD, "flex flex-1 flex-col gap-(--space-2) border-hair bg-panel")}>
        <div className="flex min-h-5 items-baseline gap-2">
          <p className="min-w-0 flex-1 text-pretty font-medium">{meeting.title}</p>
          <span className="shrink-0 text-xs text-text-3 tabular-nums">
            {timeText(meeting.start)}, {meeting.minutes} minutes
          </span>
        </div>
        <RichEditor
          value={meeting.summary ?? ""}
          label={`What was said in ${meeting.title}`}
          placeholder="What was said"
          className="max-w-prose"
          onLeave={(summary) => {
            if (summary !== (meeting.summary ?? "")) setMeeting(meeting.id, { summary });
          }}
        />
        <Guests data={data} meeting={meeting} />
      </div>
    </article>
  );
}

function Written({ note }: { note: Note }) {
  const fresh = isFresh(note.id);
  const [open, setOpen] = useState(fresh);
  return (
    <article aria-label={note.title || "Note"} className="flex min-w-0 gap-2">
      <span className="grid size-5 shrink-0 translate-y-(--space-3) place-items-center text-icon">
        <NotebookPen className="size-4" aria-label="Note" />
      </span>
      <div className={cn(CARD, "flex-1 border-dashed border-hair-2 bg-panel")}>
        {open ? (
          <NotePaper note={note} autoFocus={fresh} />
        ) : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            title="Open the note"
            className="flex w-full min-w-0 flex-col gap-1.5 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span className="flex w-full items-baseline gap-2">
              <span className="min-w-0 flex-1 text-pretty">
                <span className="font-medium">{note.title || "Untitled"}</span>
                <span className="text-text-3">, {whoName(note.by)}</span>
              </span>
              <span className="shrink-0 text-xs text-text-3 tabular-nums">
                {timeText(note.created)}
              </span>
            </span>
            <span className="line-clamp-4 text-pretty text-text-2">
              {gistOf(note.body) || "Empty"}
            </span>
          </button>
        )}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------- the box that answers

const KINDS = [
  ["email", "Email", Mail],
  ["note", "Note", NotebookPen],
  ["call", "Call", PhoneCall],
] as const;

function Box({
  data,
  rec,
  writing,
  onWriting,
}: {
  data: Data;
  rec: Rec;
  writing: Writing | null;
  onWriting: (writing: Writing | null) => void;
}) {
  const connect = useConnect();
  const threads = threadsOf(around(data, rec.ref).emails);
  // An answer goes to the conversation that was last, unless it is somebody else's.
  const last = threads.find((thread) => thread.some((mail) => mail.mailbox === MY_ID));
  const thread = writing?.thread
    ? threads.find((one) => one[0]?.thread === writing.thread)
    : undefined;
  const nearest = nearestOf(data, rec);
  const close = () => onWriting(null);
  const open = (what: Writing["what"]) =>
    onWriting({ what, ...(what === "email" ? { thread: last?.[0]?.thread } : {}) });
  const frame = "mx-auto w-full max-w-3xl px-(--space-5) @max-xl:px-(--space-3)";
  if (!writing)
    return (
      <div className="shrink-0 pt-1 pb-(--space-4) @max-xl:pb-(--space-3)">
        <div className={frame}>
          <div className="flex items-center gap-1 rounded-xl border border-hair-2 bg-card p-1 shadow-(--sh-card)">
            {/* The kinds stand where they stay when the box is open. */}
            {KINDS.map(([what, name, Icon]) => (
              <Button key={what} variant="ghost" size="sm" onClick={() => open(what)}>
                <Icon data-icon="inline-start" />
                <span className="@max-md:sr-only">{name}</span>
              </Button>
            ))}
            <button
              type="button"
              onClick={() => open(connect ? "note" : "email")}
              className="h-(--ctl) min-w-0 flex-1 truncate rounded-lg px-(--space-3) text-left text-text-3 outline-none hover:text-text-2 focus-visible:ring-2 focus-visible:ring-ring"
            >
              {connect
                ? "Write a note"
                : last
                  ? `Reply to ${namesOf(data, [...new Set([last[0]?.from ?? "", ...(last[0]?.to ?? [])])].filter(isContact))}`
                  : nearest
                    ? `Write to ${nearest.name.split(" ")[0] ?? ""}`
                    : "Write an email"}
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <div className="shrink-0 pt-1 pb-(--space-4) @max-xl:pb-(--space-3)">
      <div className={frame}>
        <div className="flex flex-col rounded-xl border border-hair-2 bg-card shadow-(--sh-card)">
          <div className="flex min-h-(--ctl) items-center gap-0.5 border-b border-hair px-1.5">
            <span role="tablist" aria-label="What to write" className="flex">
              {KINDS.map(([what, name]) => (
                <button
                  key={what}
                  type="button"
                  role="tab"
                  aria-selected={writing.what === what}
                  onClick={() => open(what)}
                  className={cn(
                    "h-6 rounded-md px-2 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                    writing.what === what && "bg-(--wash-on) font-medium text-foreground",
                  )}
                >
                  {name}
                </button>
              ))}
            </span>
            {writing.what === "email" && thread?.[0] && (
              <span className="ml-2 flex min-w-0 items-center text-text-2">
                <span className="truncate">Re: {thread[0].subject}</span>
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label="Write a new email instead"
                  title="Write a new email instead"
                  onClick={() => onWriting({ what: "email" })}
                >
                  <X />
                </Button>
              </span>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              className="ml-auto"
              aria-label="Fold the box"
              title="Fold"
              onClick={close}
            >
              <ChevronDown />
            </Button>
          </div>
          {writing.what === "email" ? (
            connect ? (
              <div className="p-(--space-3) pb-0">
                <NoMailbox line />
              </div>
            ) : (
              <Compose
                key={thread?.[0]?.thread ?? "new"}
                bare
                data={data}
                rec={rec}
                {...(thread ? { thread } : {})}
                close={close}
                reopen={() => onWriting(writing)}
              />
            )
          ) : writing.what === "note" ? (
            <QuickNote rec={rec} close={close} />
          ) : (
            <LogCall bare data={data} rec={rec} close={close} />
          )}
        </div>
      </div>
    </div>
  );
}

function QuickNote({ rec, close }: { rec: Rec; close: () => void }) {
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const ready = title.trim() !== "" || body.trim() !== "";
  const save = () => {
    if (!ready) return;
    const company = typeof rec.values.company === "string" ? [rec.values.company] : [];
    close();
    const id = addNote({ title: title.trim(), body, about: [rec.ref, ...company], ...fromList() });
    toast("Note added", { id, action: { label: "Undo", onClick: () => deleteNote(id) } });
  };
  return (
    <form
      aria-label="New note"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="flex min-w-0 flex-col"
    >
      <input
        aria-label="Title"
        placeholder="Title"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        className="h-(--ctl) border-b border-hair bg-transparent px-3 font-medium outline-none placeholder:font-normal placeholder:text-faint"
      />
      <RichEditor
        value=""
        autoFocus
        onChange={setBody}
        onSubmit={save}
        label="Note"
        placeholder="Write what was said. Type @ to mention somebody."
        className="min-h-20"
      >
        {(tools, text) => (
          <>
            <div className="max-h-[36vh] overflow-y-auto px-3 py-2.5">{text}</div>
            <div className="flex flex-wrap items-center gap-1 border-t border-hair p-(--space-1-5)">
              {/* First, where a message about what was just done never covers it. */}
              <Button type="submit" size="sm" disabled={!ready} title="⌘ Enter" className="mr-1">
                Add note
              </Button>
              {tools}
            </div>
          </>
        )}
      </RichEditor>
    </form>
  );
}
