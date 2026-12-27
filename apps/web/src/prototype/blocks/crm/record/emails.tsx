// PROTOTYPE ONLY. The mail with a contact, or with everybody at a company or of a deal, by
// conversation. Each opens where it stands.
import { ChevronRight, Lock, Mail, Paperclip } from "lucide-react";
import { useMemo, useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { useConnect } from "../connect/mailbox";
import { whenLabel } from "../dates";
import { around } from "../derive";
import { Actor, firstName } from "../marks";
import type { Data, Rec } from "../model";
import { gistOf } from "../values";
import { Compose, hasDraft } from "./compose";
import { NoMailbox } from "./no-mailbox";
import { Thread } from "./thread";
import { canRead, firstOf, partyOf, threadsOf } from "./who";

export function Emails({
  data,
  rec,
  writing,
  onWriting,
  onLog,
  start = null,
}: {
  data: Data;
  rec: Rec;
  writing: boolean;
  onWriting: (on: boolean) => void;
  onLog: () => void;
  /** The conversation that is open from the start. */
  start?: string | null;
}) {
  const connect = useConnect();
  const { emails } = around(data, rec.ref);
  const threads = useMemo(() => threadsOf(emails), [emails]);
  const [open, setOpen] = useState<string | null>(start);
  if (connect && threads.length === 0) return <NoMailbox onLog={onLog} />;
  return (
    <div className="flex flex-col">
      {connect ? (
        <NoMailbox line />
      ) : writing ? (
        <Compose
          data-changes
          data={data}
          rec={rec}
          close={() => onWriting(false)}
          reopen={() => onWriting(true)}
          className="mb-(--space-4)"
        />
      ) : (
        <div className="flex items-center justify-between pb-(--space-2)">
          <span className="text-text-2">
            {threads.length === 0
              ? "No emails yet"
              : `${String(threads.length)} ${threads.length === 1 ? "conversation" : "conversations"}`}
          </span>
          <Button variant="outline" size="sm" onClick={() => onWriting(true)}>
            <Mail data-icon="inline-start" />
            {hasDraft(rec) ? "Continue your draft" : "New email"}
          </Button>
        </div>
      )}
      {threads.length > 0 && (
        <ul className="border-t border-hair">
          {threads.map((thread) => {
            const [last] = thread;
            if (!last) return null;
            const shown = open === last.thread;
            return (
              <li key={last.thread} className="border-b border-hair">
                <button
                  type="button"
                  aria-expanded={shown}
                  onClick={() => setOpen(shown ? null : last.thread)}
                  className="-mx-2 flex w-[calc(100%+1rem)] items-start gap-(--space-3) rounded-md px-2 py-(--space-2-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  <Actor who={partyOf(data, last.from)} />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 truncate font-medium">{last.subject}</span>
                      {thread.length > 1 && (
                        <span className="text-xs text-text-3 tabular-nums">{thread.length}</span>
                      )}
                      {thread.some((mail) => mail.files?.length) && (
                        <Paperclip className="size-3 shrink-0 text-icon" aria-label="With a file" />
                      )}
                      {hasDraft(rec, thread) && (
                        <span className="shrink-0 text-xs text-accent-ink">Draft</span>
                      )}
                      <span className="ml-auto shrink-0 text-xs text-text-3 tabular-nums">
                        {whenLabel(last.at)}
                      </span>
                    </span>
                    {!shown && (
                      <span className="flex min-w-0 items-center gap-1.5 text-text-2">
                        {!canRead(last) && (
                          <Lock className="size-3 shrink-0 text-icon" aria-hidden />
                        )}
                        <span className="truncate">
                          {canRead(last)
                            ? `${firstOf(data, last.from)}: ${gistOf(last.body)}`
                            : `In ${firstName(last.mailbox)}’s mailbox`}
                        </span>
                      </span>
                    )}
                  </span>
                  <ChevronRight
                    aria-hidden
                    className={cn("mt-0.5 size-3.5 shrink-0 text-icon", shown && "rotate-90")}
                  />
                </button>
                {shown && (
                  <Thread
                    data={data}
                    rec={rec}
                    thread={thread}
                    className="pt-(--space-2) pb-(--space-4) pl-8 @max-md:pl-0"
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
