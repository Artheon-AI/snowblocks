// PROTOTYPE ONLY. What can be done with an item of the CRM where it is read, in the Inbox.
import { ArrowRight, CircleCheck } from "lucide-react";
import { useState } from "react";

import { go, resolveInbox, type InboxView } from "../../../nav";
import { Button } from "../../../ui/button";
import { openWindow, told } from "../actions";
import { whenLabel } from "../dates";
import { memberName } from "../marks";
import { askForEmails, recordIn, shareEmails, useCrm } from "../model";
import { TaskLine } from "../task-line";
import { GOOGLE_ITEM, questionOf, TASKS_ITEM, tasksDue } from "./inbox";

export function CrmNeeds({ item }: { item: InboxView }) {
  if (item.id === GOOGLE_ITEM)
    return (
      <div>
        <Button onClick={() => openWindow("connect", { name: "again" })}>Connect again</Button>
      </div>
    );
  if (item.id === TASKS_ITEM) return <Today />;
  return <Reading item={item} />;
}

/** Somebody wants to read a conversation of yours. */
function Reading({ item }: { item: InboxView }) {
  const data = useCrm();
  const question = questionOf(data, item.id);
  if (!question) return null;
  const { mails, who } = question;
  const ids = mails.map((mail) => mail.id);
  const name = who.map(memberName).join(" and ").split(" ")[0] ?? "";
  if (item.resolved)
    return (
      <p className="flex items-center gap-2">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-mark-green" />
        {item.resolved}
      </p>
    );
  const answer = (how: string) => {
    for (const one of who) askForEmails(ids, one, false);
    resolveInbox(item.id, how);
  };
  return (
    <div className="flex flex-col gap-(--space-4)">
      <ul className="flex flex-col rounded-xl border border-hair">
        {mails.map((mail) => (
          <li
            key={mail.id}
            className="flex flex-col gap-0.5 border-hair px-(--space-4) py-(--space-3) not-first:border-t"
          >
            <span className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-medium">
                {memberName(mail.from) || recordIn(data, mail.from)?.name}
              </span>
              <span className="shrink-0 text-xs text-text-3 tabular-nums">
                {whenLabel(mail.at)}
              </span>
            </span>
            <span className="line-clamp-2 text-pretty text-text-2 first-letter:uppercase">
              {mail.body.split("\n\n")[1] ?? mail.body}
            </span>
          </li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button
          onClick={() => {
            answer("Your team can read it");
            told("Your team can read this conversation", shareEmails(ids, "all"));
          }}
        >
          Open it to the team
        </Button>
        <Button
          variant="outline"
          onClick={() => answer(name ? `${name} cannot read it` : "Not now")}
        >
          Not now
        </Button>
      </div>
    </div>
  );
}

function Today() {
  const data = useCrm();
  // What was there when it was opened stays, ticked or not.
  const [ids] = useState(() => tasksDue(data).map((task) => task.id));
  return (
    <div className="flex flex-col gap-(--space-3)">
      <ul className="flex flex-col">
        {ids.map((id) => {
          const task = data.tasks[id];
          return task ? <TaskLine key={id} task={task} /> : null;
        })}
      </ul>
      <Button variant="ghost" className="-ml-2.5 self-start" onClick={() => go("b/crm/tasks")}>
        All tasks
        <ArrowRight data-icon="inline-end" />
      </Button>
    </div>
  );
}
