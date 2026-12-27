// PROTOTYPE ONLY. One conversation by email, to read and to answer where it stands. Of a
// colleague's mail the team sees who, when and the subject, and can ask for the rest. Of your own
// you say how much they see: this, everything with somebody, or all of it.
import { ChevronDown, Lock, Reply, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { told } from "../actions";
import { dayAndTime, fullDate } from "../dates";
import { Actor, firstName } from "../marks";
import {
  answerAsking,
  askForEmails,
  crm,
  MY_ID,
  recordIn,
  shareEmails,
  type Data,
  type Email,
  type Rec,
} from "../model";
import { RichText } from "../rich-editor";
import { gistOf } from "../values";
import { Compose, hasDraft } from "./compose";
import { FileChips } from "./file-look";
import { canRead, isContact, namesOf, partyOf } from "./who";

// ---------------------------------------------------------------- who sees it

const mineOf = (data: Data) => Object.values(data.emails).filter((mail) => mail.mailbox === MY_ID);
const open = (mails: Email[]) => mails.length > 0 && mails.every((mail) => mail.shared === "all");

/** What the team sees of your conversation, and how to change it. */
export function Sharing({ data, thread, rec }: { data: Data; thread: Email[]; rec: Rec }) {
  const partner =
    rec.kind === "person"
      ? rec.ref
      : thread.flatMap((mail) => [mail.from, ...mail.to]).find(isContact);
  const person = partner ? recordIn(data, partner) : undefined;
  const mine = mineOf(data);
  const theirs = mine.filter((mail) =>
    [mail.from, ...mail.to, ...(mail.cc ?? [])].includes(partner ?? "-"),
  );
  const value = open(mine) ? "all" : open(theirs) ? "person" : open(thread) ? "thread" : "subject";
  const pick = (next: string) => {
    if (next === value) return;
    const [mails, text] =
      next === "all"
        ? [mine, "Your team can read all of your mail"]
        : next === "person"
          ? [theirs, `Your team can read everything with ${person?.name ?? "them"}`]
          : [thread, next === "thread" ? "Your team can read this conversation" : ""];
    if (next === "subject") {
      // Taking it back takes back as much as was open.
      const wide = value === "all" ? mine : value === "person" ? theirs : thread;
      told(
        "Your team sees who, when and the subject",
        shareEmails(
          wide.map((mail) => mail.id),
          "subject",
        ),
      );
      return;
    }
    told(
      text,
      shareEmails(
        mails.map((mail) => mail.id),
        "all",
      ),
    );
  };
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="xs"
            className="font-normal text-text-2"
            title="Who sees it"
          />
        }
      >
        {value === "subject" ? <Lock /> : <Users />}
        {value === "subject" ? "Team sees the subject" : "Team can read it"}
        <ChevronDown />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Your team can read</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={value} onValueChange={(next) => pick(String(next))}>
            <DropdownMenuRadioItem value="subject" closeOnClick>
              Only who, when and the subject
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="thread" closeOnClick>
              {thread.length > 1 ? "This conversation" : "This email"}
            </DropdownMenuRadioItem>
            {person && (
              <DropdownMenuRadioItem value="person" closeOnClick>
                <span className="truncate">Everything with {person.name}</span>
              </DropdownMenuRadioItem>
            )}
            <DropdownMenuRadioItem value="all" closeOnClick>
              All of your mail
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** A colleague wants to read it, and you say yes or not now. */
export function Asked({ thread }: { thread: Email[] }) {
  const mine = thread.filter((mail) => mail.mailbox === MY_ID);
  const who = [...new Set(mine.flatMap((mail) => mail.asked ?? []))];
  if (who.length === 0) return null;
  const ids = mine.map((mail) => mail.id);
  const names = who.map(firstName).join(" and ");
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-(--wash) py-1.5 pr-1.5 pl-3">
      <span className="min-w-44 flex-1 text-pretty">{names} asked to read this conversation.</span>
      <span className="-ml-1.5 flex items-center gap-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() => told("Your team can read this conversation", answerAsking(ids, true))}
        >
          Share with the team
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => told(`${names} cannot read it`, answerAsking(ids, false))}
        >
          Not now
        </Button>
      </span>
    </div>
  );
}

/** Where a colleague's words would be. */
export function Locked({ thread }: { thread: Email[] }) {
  const locked = thread.filter((mail) => !canRead(mail));
  const [first] = locked;
  if (!first) return null;
  const ids = locked.map((mail) => mail.id);
  const asked = locked.every((mail) => mail.asked?.includes(MY_ID));
  const owner = firstName(first.mailbox);
  // Who left cannot be asked any more.
  const left = crm().config.all.gone?.includes(first.mailbox);
  return (
    <div className="flex min-h-(--ctl) flex-wrap items-center gap-2 rounded-lg border border-dashed border-hair-2 py-1 pr-1 pl-3 text-text-2">
      <Lock className="size-3.5 shrink-0 text-icon" aria-hidden />
      <span className="min-w-0 flex-1 text-pretty">
        {left
          ? `${owner} left and had not shared this.`
          : asked
            ? `You asked ${owner} to share it.`
            : `Only ${owner} can read this.`}
      </span>
      {left ? null : asked ? (
        <Button variant="ghost" size="sm" onClick={() => askForEmails(ids, MY_ID, false)}>
          Take back
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={() => {
            askForEmails(ids, MY_ID, true);
            toast(`${owner} was asked`, { id: "asked" });
            // In the prototype the colleague answers after a few seconds.
            window.setTimeout(() => {
              if (!ids.every((id) => crm().emails[id]?.asked?.includes(MY_ID))) return;
              askForEmails(ids, MY_ID, false);
              shareEmails(ids, "all");
              toast(`${owner} shared “${first.subject}” with the team`, { id: "asked" });
            }, 6000);
          }}
        >
          Ask for access
        </Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- reading

/** One email with who wrote it to whom. */
export function Message({
  data,
  mail,
  folded = false,
  onUnfold,
  end,
}: {
  data: Data;
  mail: Email;
  /** Only its first words, because newer ones follow. */
  folded?: boolean;
  onUnfold?: () => void;
  end?: ReactNode;
}) {
  const from = partyOf(data, mail.from);
  if (folded)
    return (
      <button
        type="button"
        onClick={onUnfold}
        className="-mx-2 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Actor who={from} />
        <span className="shrink-0 font-medium">{from.name}</span>
        <span className="min-w-0 flex-1 truncate text-text-2">
          {canRead(mail) ? gistOf(mail.body) : ""}
        </span>
        <span className="shrink-0 text-xs text-text-3 tabular-nums">{dayAndTime(mail.at)}</span>
      </button>
    );
  return (
    <div className="flex min-w-0 gap-2">
      <Actor who={from} />
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex min-h-5 items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-text-2">
            <b className="font-medium text-foreground">{from.name}</b> to {namesOf(data, mail.to)}
            {mail.cc?.length ? `, cc ${namesOf(data, mail.cc)}` : ""}
          </p>
          {end}
          <time
            dateTime={mail.at}
            title={fullDate(mail.at)}
            className="shrink-0 text-xs text-text-3 tabular-nums"
          >
            {dayAndTime(mail.at)}
          </time>
        </div>
        {canRead(mail) ? (
          <>
            <RichText body={mail.body} className="max-w-prose" />
            <FileChips files={mail.files ?? []} />
          </>
        ) : null}
      </div>
    </div>
  );
}

/** Oldest first. All but the last two are folded into their first words. */
export function Thread({
  data,
  rec,
  thread,
  className,
}: {
  data: Data;
  rec: Rec;
  /** Its newest email first. */
  thread: Email[];
  className?: string;
}) {
  const [shown, setShown] = useState<string[]>([]);
  const [answering, setAnswering] = useState(() => hasDraft(rec, thread));
  const order = [...thread].reverse();
  const readable = thread.some(canRead);
  const mine = thread.some((mail) => mail.mailbox === MY_ID);
  return (
    <div className={cn("flex min-w-0 flex-col gap-(--space-4)", className)}>
      <Asked thread={thread} />
      <div className="flex flex-col gap-(--space-4)">
        {order.map((mail, index) => (
          <Message
            key={mail.id}
            data={data}
            mail={mail}
            folded={
              canRead(mail) &&
              index < order.length - 2 &&
              !shown.includes(mail.id) &&
              order.length > 2
            }
            onUnfold={() => setShown([...shown, mail.id])}
          />
        ))}
      </div>
      <Locked thread={thread} />
      {answering ? (
        <Compose
          data={data}
          rec={rec}
          thread={thread}
          close={() => setAnswering(false)}
          reopen={() => setAnswering(true)}
        />
      ) : (
        (mine || readable) && (
          <div className="flex flex-wrap items-center gap-2">
            <Button data-changes variant="outline" size="sm" onClick={() => setAnswering(true)}>
              <Reply data-icon="inline-start" />
              Reply
            </Button>
            {mine && (
              <span className="ml-auto">
                <Sharing data={data} thread={thread} rec={rec} />
              </span>
            )}
          </div>
        )
      )}
    </div>
  );
}
