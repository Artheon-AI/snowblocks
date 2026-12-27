// PROTOTYPE ONLY. The mail with a contact, or with everybody at a company or of a deal, by
// conversation. Colleagues see who wrote when and the subject, and can ask for the rest.
import { ChevronRight, Lock, Mail, Reply } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { Input } from "../../../ui/input";
import { Textarea } from "../../../ui/textarea";
import { useConnect } from "../connect/mailbox";
import { dayAndTime, whenLabel } from "../dates";
import { around } from "../derive";
import { Actor, firstName } from "../marks";
import { MY_ID, recordIn, sendEmail, type Data, type Email, type Rec } from "../model";
import { canRead, partyOf } from "./activity";

/** Whom an email from this page goes to: the contact, or those of the company or deal. */
function peopleOf(data: Data, rec: Rec): Rec[] {
  if (rec.kind === "person") return [rec];
  return around(data, rec.ref).contacts;
}

export function Emails({
  data,
  rec,
  writing,
  onWriting,
}: {
  data: Data;
  rec: Rec;
  writing: boolean;
  onWriting: (on: boolean) => void;
}) {
  const connect = useConnect();
  const { emails } = around(data, rec.ref);
  const threads = useMemo(() => {
    const all = new Map<string, Email[]>();
    for (const email of emails) all.set(email.thread, [...(all.get(email.thread) ?? []), email]);
    return [...all.values()];
  }, [emails]);
  const [open, setOpen] = useState<string | null>(null);
  if (connect)
    return (
      <div className="flex flex-col items-start gap-(--space-3) py-(--space-3)">
        <p className="max-w-prose text-pretty text-text-2">{connect.text}</p>
        {connect.action && (
          <Button variant="outline" onClick={connect.run}>
            <Mail data-icon="inline-start" />
            {connect.action}
          </Button>
        )}
      </div>
    );
  return (
    <div className="flex flex-col">
      {writing ? (
        <Compose data={data} rec={rec} close={() => onWriting(false)} />
      ) : (
        <div className="flex items-center justify-between pb-(--space-2)">
          <span className="text-text-2">
            {threads.length === 0
              ? "No emails yet"
              : `${String(threads.length)} ${threads.length === 1 ? "conversation" : "conversations"}`}
          </span>
          <Button variant="outline" size="sm" onClick={() => onWriting(true)}>
            <Mail data-icon="inline-start" />
            New email
          </Button>
        </div>
      )}
      <ul className="border-t border-hair">
        {threads.map((thread) => {
          const [last] = thread;
          if (!last) return null;
          const shown = open === last.thread;
          const from = partyOf(data, last.from);
          return (
            <li key={last.thread} className="border-b border-hair">
              <button
                type="button"
                aria-expanded={shown}
                onClick={() => setOpen(shown ? null : last.thread)}
                className="flex w-full items-start gap-(--space-3) py-(--space-2-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <Actor who={from} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="flex items-baseline gap-2">
                    <span className="min-w-0 truncate font-medium">{last.subject}</span>
                    {thread.length > 1 && (
                      <span className="text-xs text-text-3 tabular-nums">{thread.length}</span>
                    )}
                    <span className="ml-auto shrink-0 text-xs text-text-3 tabular-nums">
                      {whenLabel(last.at)}
                    </span>
                  </span>
                  {!shown && (
                    <span className="truncate text-text-2">
                      {from.name.split(" ")[0]}:{" "}
                      {canRead(last)
                        ? last.body.replace(/^[^\n]*\n+/, "").replaceAll("\n", " ")
                        : `Only ${firstName(last.mailbox)} can read this email.`}
                    </span>
                  )}
                </span>
                <ChevronRight
                  aria-hidden
                  className={cn("mt-0.5 size-3.5 shrink-0 text-icon", shown && "rotate-90")}
                />
              </button>
              {shown && <Thread data={data} thread={thread} />}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Thread({ data, thread }: { data: Data; thread: Email[] }) {
  const [answer, setAnswer] = useState<string | null>(null);
  const [first] = thread;
  if (!first) return null;
  if (!canRead(first))
    return (
      <div className="flex items-center gap-2 pb-(--space-3-5) pl-8 text-text-2">
        <Lock className="size-3.5 shrink-0 text-icon" aria-hidden />
        Only {firstName(first.mailbox)} can read this email.
        <Button
          variant="outline"
          size="xs"
          onClick={() =>
            toast(`${firstName(first.mailbox)} was asked`, {
              id: "asked",
              description: "You see the email here once it is shared.",
            })
          }
        >
          Ask for access
        </Button>
      </div>
    );
  const others = [...new Set(thread.flatMap((mail) => [mail.from, ...mail.to]))].filter((who) =>
    who.includes(":"),
  );
  return (
    <div className="flex flex-col gap-(--space-4) pb-(--space-4) pl-8">
      {[...thread].reverse().map((mail) => (
        <div key={mail.id} className="flex flex-col gap-1">
          <p className="flex items-baseline gap-2">
            <span className="font-medium">{partyOf(data, mail.from).name}</span>
            <span className="min-w-0 truncate text-text-3">
              to {mail.to.map((to) => partyOf(data, to).name.split(" ")[0]).join(", ")}
            </span>
            <span className="ml-auto shrink-0 text-xs text-text-3 tabular-nums">
              {dayAndTime(mail.at)}
            </span>
          </p>
          <p className="max-w-prose leading-relaxed text-pretty whitespace-pre-wrap text-(--prose)">
            {mail.body}
          </p>
        </div>
      ))}
      {answer === null ? (
        <Button variant="outline" size="sm" className="self-start" onClick={() => setAnswer("")}>
          <Reply data-icon="inline-start" />
          Reply
        </Button>
      ) : (
        <form
          className="flex flex-col items-start gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (!answer.trim()) return;
            sendEmail({
              to: others,
              subject: first.subject,
              body: answer.trim(),
              thread: first.thread,
            });
            setAnswer(null);
            toast("Reply sent", { id: "sent" });
          }}
        >
          <Textarea
            autoFocus
            aria-label="Reply"
            value={answer}
            onChange={(event) => setAnswer(event.target.value)}
          />
          <div className="flex gap-2">
            <Button type="submit" size="sm">
              Send
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setAnswer(null)}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}

function Compose({ data, rec, close }: { data: Data; rec: Rec; close: () => void }) {
  const people = peopleOf(data, rec).filter((person) => person.values.email);
  const [to, setTo] = useState<string[]>(people.slice(0, 1).map((person) => person.ref));
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), []);
  const ready = to.length > 0 && body.trim() !== "";
  return (
    <form
      className="mb-(--space-4) flex flex-col rounded-lg border border-hair-2 bg-card shadow-(--sh-card)"
      onSubmit={(event) => {
        event.preventDefault();
        if (!ready) return;
        sendEmail({ to, subject: subject.trim() || "No subject", body: body.trim() });
        close();
        toast(`Sent to ${to.map((ref) => recordIn(data, ref)?.name).join(" and ")}`, {
          id: "sent",
        });
      }}
    >
      <div className="flex min-h-(--line-h) flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1">
        <span className="text-text-2">To</span>
        {people.length === 0 && (
          <span className="text-text-3">Nobody here has an email address</span>
        )}
        {people.slice(0, 8).map((person) => {
          const on = to.includes(person.ref);
          return (
            <button
              key={person.ref}
              type="button"
              aria-pressed={on}
              onClick={() =>
                setTo(on ? to.filter((ref) => ref !== person.ref) : [...to, person.ref])
              }
              className={cn(
                "h-6 rounded-md px-1.5 text-text-3 outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                on && "bg-(--wash-on) text-foreground hover:bg-(--wash-press)",
              )}
            >
              {person.name}
            </button>
          );
        })}
      </div>
      <Input
        ref={field}
        aria-label="Subject"
        placeholder="Subject"
        value={subject}
        onChange={(event) => setSubject(event.target.value)}
        className="h-(--line-h) rounded-none border-0 border-b border-hair bg-transparent px-3 font-medium shadow-none hover:border-hair focus-visible:border-hair focus-visible:bg-transparent"
      />
      <textarea
        aria-label="Email"
        placeholder="Write an email"
        value={body}
        onChange={(event) => setBody(event.target.value)}
        className="field-sizing-content min-h-32 resize-none bg-transparent px-3 py-2.5 leading-relaxed outline-none placeholder:text-faint"
      />
      <div className="flex items-center gap-2 border-t border-hair p-2">
        <span className="min-w-0 flex-1 truncate px-1 text-xs text-text-3">
          From {MY_ID}@tidewater.example
        </span>
        <Button variant="ghost" size="sm" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={!ready}>
          Send
        </Button>
      </div>
    </form>
  );
}
