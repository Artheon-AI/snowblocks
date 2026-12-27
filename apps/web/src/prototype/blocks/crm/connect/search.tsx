// PROTOTYPE ONLY. What the search window finds in the CRM beyond its pages and records: tasks,
// notes, saved views, conversations and commands. And what can be done to a record from there.
import {
  Building2,
  Check,
  CheckSquare,
  FileInput,
  Link2,
  List as ListIcon,
  Mail,
  PanelRight,
  Plug,
  Plus,
  Settings2,
  SquarePen,
  StickyNote,
  Table2,
  Trash2,
  UserRound,
} from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { go, looksOnly, openRecord, openSettings } from "../../../nav";
import type { Entry } from "../../../shared/palette";
import { setTweak } from "../../../tweaks";
import { finish, moveDeals, openWindow, told } from "../actions";
import { dayLabel, whenLabel } from "../dates";
import { around } from "../derive";
import { Dot, memberName, RecordMark } from "../marks";
import {
  addToList,
  KIND_NAME,
  MY_ID,
  recordIn,
  setField,
  type Data,
  type Email,
  type Rec,
  type Ref,
} from "../model";
import { emailsOf, phonesOf } from "../many";
import { viewsOf } from "../schema";
import { gistOf } from "../values";
import { rememberView } from "../view-state";
import { IN_CRM } from "./parts";

type Draft = Omit<Entry, "text"> & { more?: string };

/** Say something to the record that is opening, once it is there to hear it. */
export function tellRecord(ref: Ref, what: "email" | "note" | "task"): void {
  openRecord(ref);
  setTimeout(() => window.dispatchEvent(new CustomEvent("crm-do", { detail: what })), 250);
}
const canSee = (mail: Email) => mail.mailbox === MY_ID || mail.shared === "all";

/** The words a record is found by, besides its name. */
export function wordsOf(data: Data, ref: Ref): string {
  const rec = recordIn(data, ref);
  if (!rec) return "";
  const { domain, title, industry, place } = rec.values;
  return [...emailsOf(rec), ...phonesOf(rec), domain, title, industry, place]
    .filter(Boolean)
    .join(" ");
}
export function markOf(data: Data, ref: Ref): ReactNode {
  const rec = recordIn(data, ref);
  return rec ? <RecordMark rec={rec} /> : null;
}

/** Records somebody changed or wrote to, the last one first. */
export function touchedBy(data: Data, name: string): Ref[] {
  const lines = Object.values(data.history)
    .filter((entry) => entry.who.type === "person" && entry.who.name === name)
    .toSorted((a, b) => b.at.localeCompare(a.at));
  return [...new Set(lines.map((entry) => entry.ref))].slice(0, 12);
}

/** Everything in the CRM that is no page and no record. */
export function crmDrafts(data: Data): Draft[] {
  const nameOf = (ref: Ref | undefined) => recordIn(data, ref)?.name;
  const list: Draft[] = [];
  for (const task of Object.values(data.tasks)) {
    if (task.done) continue;
    const [about] = task.about;
    list.push({
      id: `task:${task.id}`,
      kind: "task",
      title: task.title,
      ...(nameOf(about) ? { note: nameOf(about) as string } : {}),
      label: task.due ? `Task, ${dayLabel(task.due)}` : "Task",
      about: `${memberName(task.owner)}${task.due ? `, due ${dayLabel(task.due)}` : ""}`,
      icon: <CheckSquare />,
      run: () => {
        if (about) {
          openRecord(about, { reveal: true });
          setTweak("crmTab", "tasks");
        } else go("b/crm/tasks");
      },
    });
  }
  for (const note of Object.values(data.notes)) {
    const [about] = note.about;
    const text = gistOf(note.body.replace(/<[^>]+>/g, " "));
    list.push({
      id: `note:${note.id}`,
      kind: "note",
      title: note.title || text.slice(0, 60),
      ...(nameOf(about) ? { note: nameOf(about) as string } : {}),
      label: "Note",
      about: text,
      more: note.body,
      icon: <StickyNote />,
      run: () => {
        if (about) {
          openRecord(about, { reveal: true });
          setTweak("crmTab", "notes");
        } else go("b/crm/notes");
      },
    });
  }
  const threads = new Map<string, Email[]>();
  for (const mail of Object.values(data.emails))
    threads.set(mail.thread, [...(threads.get(mail.thread) ?? []), mail]);
  for (const [id, mails] of threads) {
    const [last] = mails.toSorted((a, b) => b.at.localeCompare(a.at));
    const who = last && [last.from, ...last.to].find((one) => one.includes(":"));
    if (!last || !who) continue;
    list.push({
      id: `mail:${id}`,
      kind: "mail",
      title: last.subject,
      ...(nameOf(who) ? { note: nameOf(who) as string } : {}),
      label: `Email, ${whenLabel(last.at)}`,
      about: canSee(last)
        ? last.body
        : `Only ${memberName(last.mailbox).split(" ")[0] ?? ""} can read this email.`,
      icon: <Mail />,
      run: () => {
        openRecord(who, { reveal: true });
        setTweak("crmTab", "emails");
      },
    });
  }
  for (const page of [
    "companies",
    "contacts",
    "deals",
    ...Object.keys(data.lists).map((id) => `list-${id}`),
  ])
    for (const view of viewsOf(data, page))
      list.push({
        id: `view:${view.id}`,
        kind: "view",
        title: view.name,
        note: page.startsWith("list-")
          ? (data.lists[page.slice(5)]?.name ?? "")
          : `${page.charAt(0).toUpperCase()}${page.slice(1)}`,
        label: "View",
        about: view.scope === "mine" ? "A view only you see" : "A saved view",
        icon: view.layout === "board" ? <ListIcon /> : <Table2 />,
        run: () => {
          rememberView(page, view.id);
          go(`b/crm/${page}`);
        },
      });
  return list;
}

/** Commands of the CRM, besides making something new. */
export function crmCommands(manages: boolean): Draft[] {
  const command = (id: string, title: string, about: string, icon: ReactNode, run: () => void) => ({
    id: `crm:${id}`,
    kind: "action" as const,
    title,
    note: "CRM",
    label: "Command",
    about,
    icon,
    run,
  });
  const change = [
    command(
      "import",
      "Import a file",
      "Companies, contacts or deals from a CSV",
      <FileInput />,
      () => openWindow("import"),
    ),
    command("trash", "Open the trash", "What was deleted in the last 30 days", <Trash2 />, () =>
      openWindow("trash"),
    ),
  ];
  return [
    ...(looksOnly() ? [] : change),
    command(
      "mail",
      "Connections",
      "The account whose mail and calendar the CRM reads",
      <Plug />,
      () => openSettings(IN_CRM),
    ),
    ...(manages
      ? [
          command(
            "stages",
            "Change the pipeline",
            "Stages, chances and lost reasons",
            <Settings2 />,
            () => openSettings("blocks/crm/pipeline"),
          ),
          command(
            "fields",
            "Change the fields",
            "What a company, contact or deal holds",
            <Settings2 />,
            () => openSettings("blocks/crm/fields"),
          ),
        ]
      : []),
  ];
}

/** "New company “Fjellpost”", for a name that is not here yet. */
export function newNamed(name: string): Draft[] {
  const make = (
    window: string,
    one: string,
    icon: ReactNode,
    ask: Parameters<typeof openWindow>[1],
  ) => ({
    id: `named:${window}`,
    kind: "create" as const,
    title: `New ${one} “${name}”`,
    label: "Command",
    about: "Opens the window with the name filled in",
    icon,
    run: () => openWindow(window, ask),
  });
  if (looksOnly()) return [];
  return [
    make("new-company", "company", <Building2 />, { name }),
    make("new-contact", "contact", <UserRound />, { name }),
    make("new-deal", "deal", <Plus />, { name }),
  ];
}

// ---------------------------------------------------------------- what can be done to one

export type Deed = { id: string; title: string; icon: ReactNode; keys?: string[]; run: () => void };

export function deedsFor(data: Data, rec: Rec): Deed[] {
  const { ref } = rec;
  const { stages, statuses } = data.config.all;
  const link = `${window.location.origin}/b/crm/${KIND_NAME[rec.kind].page}/${ref}`;
  const step = around(data, ref).tasks.find((task) => !task.done);
  const deeds: Deed[] = [
    {
      id: "open",
      title: "Open",
      icon: <PanelRight />,
      keys: ["↵"],
      run: () => openRecord(ref, { reveal: true }),
    },
    {
      id: "page",
      title: "Open as a page",
      icon: <SquarePen />,
      run: () => openRecord(ref, { force: "page" }),
    },
    {
      id: "task",
      title: "Add a task",
      icon: <CheckSquare />,
      keys: ["T"],
      run: () => openWindow("new-task", { refs: [ref] }),
    },
    {
      id: "note",
      title: "Write a note",
      icon: <StickyNote />,
      keys: ["C"],
      run: () => tellRecord(ref, "note"),
    },
    ...(rec.kind === "deal"
      ? stages
          .filter((stage) => stage.id !== rec.values.stage)
          .map((stage) => ({
            id: `stage-${stage.id}`,
            title: `Move to ${stage.name}`,
            icon: <Dot tone={stage.tone} className="mx-1 size-2" />,
            run: () => moveDeals([ref], stage.id),
          }))
      : [
          {
            id: "email",
            title: "Write an email",
            icon: <Mail />,
            keys: ["E"],
            run: () => tellRecord(ref, "email"),
          },
        ]),
    ...(rec.kind === "company"
      ? [
          {
            id: "deal",
            title: "Add a deal",
            icon: <Plus />,
            run: () => openWindow("new-deal", { values: { company: ref } }),
          },
          ...statuses
            .filter((status) => status.id !== rec.values.status)
            .map((status) => ({
              id: `status-${status.id}`,
              title: `Mark as ${status.name.toLowerCase()}`,
              icon: <Dot tone={status.tone} className="mx-1 size-2" />,
              run: () =>
                told(
                  `${rec.name} is marked as ${status.name.toLowerCase()}`,
                  setField(ref, "status", status.id),
                ),
            })),
        ]
      : []),
    ...(step
      ? [
          {
            id: "done",
            title: `Finish “${step.title}”`,
            icon: <Check />,
            run: () => finish(step.id),
          },
        ]
      : []),
    ...Object.values(data.lists)
      .filter((list) => list.of === rec.kind && !list.entries.some((entry) => entry.ref === ref))
      .map((list) => ({
        id: `list-${list.id}`,
        title: `Add to ${list.name}`,
        icon: <ListIcon />,
        run: () => told(`${rec.name} is in ${list.name}`, addToList(list.id, [ref])),
      })),
    {
      id: "link",
      title: "Copy the link",
      icon: <Link2 />,
      run: () => {
        void navigator.clipboard?.writeText(link).catch(() => undefined);
        toast("Link copied");
      },
    },
  ];
  return looksOnly() ? deeds.filter((deed) => ["open", "page", "link"].includes(deed.id)) : deeds;
}
