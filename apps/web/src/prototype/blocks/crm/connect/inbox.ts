// PROTOTYPE ONLY. What the CRM puts in the Inbox: a mailbox that lost its permission, a colleague who
// wants to read a conversation, and the tasks of today in one line. Each goes away by itself once it
// is dealt with, also when that happened in the CRM.
import { useMemo } from "react";

import { PEOPLE, type InboxItem } from "../../../data";
import { useProto } from "../../../state";
import { timeOf, TODAY } from "../dates";
import { MY_ID, recordIn, useCrm, type Data, type Email, type Task } from "../model";
import { useMailbox } from "./store";

export const GOOGLE_ITEM = "crm-google";
export const TASKS_ITEM = "crm-tasks";
const READ = "crm-read-";

const memberName = (id: string) => PEOPLE.find((person) => person.id === id)?.name ?? "";

/** Who asked, for as long as the answered question stands in the Inbox. */
const askers = new Map<string, string[]>();

/** The emails of the conversation a question in the Inbox is about, and who asked. */
export function questionOf(data: Data, item: string): { mails: Email[]; who: string[] } | null {
  if (!item.startsWith(READ)) return null;
  const mails = Object.values(data.emails)
    .filter((mail) => mail.mailbox === MY_ID && mail.thread === item.slice(READ.length))
    .sort((a, b) => a.at.localeCompare(b.at));
  const asking = [...new Set(mails.flatMap((mail) => mail.asked ?? []))];
  if (asking.length > 0) askers.set(item, asking);
  return { mails, who: asking.length > 0 ? asking : (askers.get(item) ?? []) };
}

/** Yours for today and before. Those ticked today stay, so that the list does not jump. */
export const tasksDue = (data: Data): Task[] =>
  Object.values(data.tasks)
    .filter(
      (task) =>
        task.owner === MY_ID &&
        task.due &&
        task.due.slice(0, 10) <= TODAY &&
        (!task.done || task.done.slice(0, 10) === TODAY),
    )
    .sort((a, b) => (a.due ?? "").localeCompare(b.due ?? ""));

export function useCrmInbox(): InboxItem[] {
  const ws = useProto((s) => s.ws);
  const answered = useProto((s) => s.inboxResolved);
  const data = useCrm();
  const mailbox = useMailbox();
  return useMemo(() => {
    const items: InboxItem[] = [];
    const base = { ws, block: "crm", from: { type: "block" as const, name: "CRM" } };
    if (mailbox === "lost")
      items.push({
        ...base,
        id: GOOGLE_ITEM,
        kind: "credentials",
        needsYou: true,
        title: "Connect Google again",
        summary: "New mail and meetings are missing since yesterday.",
        body: [
          "Google took back the permission of mara@tidewater.example, which happens after a new password.",
          "What was read before is still there. Once you connect again, the days between are read too.",
        ],
        when: "Yesterday",
        day: "Yesterday",
        unread: true,
        severity: "warning",
      });
    const threads = new Set(
      Object.values(data.emails).flatMap((mail) =>
        mail.mailbox === MY_ID && (mail.asked?.length || answered[`${READ}${mail.thread}`])
          ? [mail.thread]
          : [],
      ),
    );
    for (const thread of threads) {
      const { mails, who } = questionOf(data, `${READ}${thread}`) ?? { mails: [], who: [] };
      const [first] = mails;
      if (!first) continue;
      const name = who.map(memberName).join(" and ") || "A colleague";
      const contact = mails
        .flatMap((mail) => [mail.from, ...mail.to])
        .find((one) => one.includes(":"));
      items.push({
        ...base,
        id: `${READ}${thread}`,
        kind: "question",
        needsYou: true,
        from: { type: "person", name },
        title: `${name.split(" ")[0] ?? name} asks to read “${first.subject}”`,
        summary: `${String(mails.length)} ${mails.length === 1 ? "email" : "emails"} with ${recordIn(data, contact)?.name ?? "a contact"}`,
        body: [
          "Colleagues see who wrote and when, and the subject. The text is yours until you open it.",
        ],
        when: "09:48",
        day: "Today",
        unread: true,
        ...(contact ? { record: contact } : {}),
      });
    }
    const due = tasksDue(data).filter((task) => !task.done);
    if (due.length > 0) {
      const [next] = due;
      items.push({
        ...base,
        id: TASKS_ITEM,
        kind: "task",
        needsYou: false,
        title: due.length === 1 ? "One task for today" : `${String(due.length)} tasks for today`,
        summary:
          due.length === 1
            ? (next?.title ?? "")
            : `${next?.title ?? ""} and ${String(due.length - 1)} more`,
        body: [],
        when: timeOf(`${TODAY}T08:00`) ?? "08:00",
        day: "Today",
        unread: true,
      });
    }
    return items;
  }, [ws, data, mailbox, answered]);
}
