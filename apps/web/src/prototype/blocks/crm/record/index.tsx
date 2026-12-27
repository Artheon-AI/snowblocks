// PROTOTYPE ONLY. The page of a company, a contact or a deal. It is a full page, a panel beside
// the page, or a window in the centre, and shows the same in each. The "Record page" tweak decides
// where the details stand when there is room for them.
import { Maximize2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { closePeek, openRecord, useDevice, usePlace } from "../../../nav";
import { PeekHistory, PeekModeMenu } from "../../../shared/open-mode";
import { store } from "../../../state";
import { setTweak, useTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import { RunLine } from "../connect/run-parts";
import { around } from "../derive";
import { Stepper } from "../header";
import { useCrmKeys } from "../keys";
import { recordIn, useCrm, type Data, type Rec } from "../model";
import { Head, type Do } from "./actions";
import { Activity } from "./activity";
import { MeetingLine, meetingsToday } from "./brief";
import { Conversation, type Writing } from "./conversation";
import { Details, Part } from "./details";
import { Emails } from "./emails";
import { Files, filesOf } from "./files";
import { Meetings } from "./meetings";
import { noteFor, RecordNotes, startNote } from "./notes";
import { Figures, Overview } from "./overview";
import { Related } from "./related";
import { Stages } from "./stages";
import { RecordTasks } from "./tasks";
import type { ItemKind } from "./timeline";

type Mode = "peek" | "page" | "modal";
type Tab = { id: string; name: string; count?: number };

/** The tabs of the page. With the conversation in the middle it stands for two of them. */
function tabsOf(data: Data, rec: Rec, compact: boolean, talks: boolean): Tab[] {
  const near = around(data, rec.ref);
  const tab = (id: string, name: string, count?: number): Tab => ({
    id,
    name,
    ...(count ? { count } : {}),
  });
  return [
    ...(talks ? [tab("conversation", "Conversation")] : []),
    tab("overview", "Overview"),
    ...(compact ? [tab("details", "Details")] : []),
    ...(talks ? [] : [tab("activity", "Activity")]),
    ...(rec.kind === "person" ? [] : [tab("contacts", "Contacts", near.contacts.length)]),
    ...(rec.kind === "deal" ? [] : [tab("deals", "Deals", near.deals.length)]),
    ...(talks
      ? []
      : [tab("emails", "Emails", new Set(near.emails.map((mail) => mail.thread)).size)]),
    tab("meetings", "Meetings", near.meetings.length),
    tab("notes", "Notes", near.notes.length),
    tab("tasks", "Tasks", near.tasks.filter((task) => !task.done).length),
    tab("files", "Files", filesOf(data, rec).length),
  ];
}
/** Where a tab of the other forms is in the conversation. */
const FILTER_OF: Record<string, ItemKind> = {
  emails: "email",
  meetings: "meeting",
  notes: "note",
};

export default function CrmRecord({ recordRef, mode }: { recordRef: string; mode: Mode }) {
  const data = useCrm();
  const place = usePlace();
  const rec = recordIn(data, recordRef);
  const phone = useDevice() === "phone";
  // The page under a panel has the keys already.
  useCrmKeys(place.kind === "block" ? (place.section ?? "companies") : "companies");
  if (!rec) return null;
  if (mode === "page") return <Body data={data} rec={rec} mode={mode} />;
  return (
    <div className={cn("flex flex-col bg-panel", phone ? "h-[88dvh] flex-none" : "min-h-0 flex-1")}>
      <div className="flex h-(--head-h) shrink-0 items-center gap-1 border-b border-hair pr-2 pl-(--space-2)">
        <PeekHistory />
        <Stepper of={rec.ref} />
        <div className="ml-auto flex shrink-0 items-center">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open as a page"
            title="Open as a page"
            onClick={() => openRecord(rec.ref, { force: "page" })}
          >
            <Maximize2 />
          </Button>
          {!phone && <PeekModeMenu />}
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Close"
            title="Close  Esc"
            onClick={closePeek}
          >
            <X />
          </Button>
        </div>
      </div>
      <Body key={rec.ref} data={data} rec={rec} mode={mode} />
    </div>
  );
}

function Body({ data, rec, mode }: { data: Data; rec: Rec; mode: Mode }) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(mode === "peek" ? 400 : 1000);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    setWidth(element.clientWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const compact = width < 700;
  const form = useTweak("crmRecord");
  const talks = form === "middle";
  // With room for three columns there are no tabs: everything that was said is in the middle.
  const wide = talks && width >= 980;
  const wanted = useTweak("crmTab");
  const tabs = tabsOf(data, rec, compact, talks);
  const first = tabs[0]?.id ?? "overview";
  const same =
    wanted === "activity" || wanted === "emails" ? (talks ? "conversation" : wanted) : wanted;
  const tab = tabs.find((entry) => entry.id === same)?.id ?? first;
  const talking = wide || tab === "conversation";
  const [writing, setWriting] = useState<Writing | null>(null);
  const [filter, setFilter] = useState<ItemKind | "all">(
    () => (wide && FILTER_OF[wanted ?? ""]) || "all",
  );
  const [thread, setThread] = useState<string | null>(null);
  const setTab = (id: string) => {
    if (wide) return setFilter(FILTER_OF[id] ?? "all");
    setTweak("crmTab", id === first ? "" : id);
  };
  const what = (one: Writing["what"]) => (writing?.what === one ? writing : null);

  const act = (doing: Do) => {
    if (doing === "task") {
      if (!wide && tab !== "overview" && tab !== "tasks") setTab("tasks");
      requestAnimationFrame(() => {
        requestAnimationFrame(() =>
          box.current?.querySelector<HTMLElement>("[data-crm-task]")?.focus(),
        );
      });
    } else if (talks) {
      setTab("conversation");
      setWriting({ what: doing });
    } else if (doing === "note") {
      setTab("notes");
      startNote(rec);
    } else {
      setTab(doing === "email" ? "emails" : "meetings");
      setWriting({ what: doing });
    }
  };
  /** One conversation, open where it can be answered. */
  const read = (id: string) => {
    if (talks) {
      setTab("conversation");
      setWriting({ what: "email", thread: id });
    } else {
      setThread(id);
      setTab("emails");
    }
  };
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const listen = (event: Event) => {
      // With a panel over the page, the keys are the panel's.
      if (mode === "page" && store.get().peek) return;
      latest.current((event as CustomEvent<Do>).detail);
    };
    window.addEventListener("crm-do", listen);
    return () => window.removeEventListener("crm-do", listen);
  }, [mode]);

  const stages = rec.kind === "deal" && <Stages data={data} rec={rec} />;
  const [today] = meetingsToday(around(data, rec.ref).meetings);
  const line = today && (
    <MeetingLine
      data={data}
      meeting={today}
      rec={rec}
      onNotes={() => {
        noteFor(rec, today);
        setTab("notes");
      }}
    />
  );
  const conversation = (
    <Conversation
      key={rec.ref}
      data={data}
      rec={rec}
      writing={writing}
      onWriting={setWriting}
      filter={filter}
      onFilter={setFilter}
    />
  );
  const page = () => {
    switch (tab) {
      case "details":
        return <Details data={data} rec={rec} />;
      case "activity":
        return <Activity data={data} rec={rec} onLog={() => act("call")} />;
      case "contacts":
        return <Related data={data} rec={rec} kind="person" />;
      case "deals":
        return <Related data={data} rec={rec} kind="deal" />;
      case "emails":
        return (
          <Emails
            key={thread}
            data={data}
            rec={rec}
            start={thread}
            writing={what("email") !== null}
            onWriting={(on) => setWriting(on ? { what: "email" } : null)}
            onLog={() => act("call")}
          />
        );
      case "meetings":
        return (
          <Meetings
            data={data}
            rec={rec}
            logging={what("call") !== null}
            onLogging={(on) => setWriting(on ? { what: "call" } : null)}
          />
        );
      case "notes":
        return <RecordNotes data={data} rec={rec} />;
      case "tasks":
        return <RecordTasks data={data} rec={rec} />;
      case "files":
        return <Files data={data} rec={rec} onThread={read} />;
      default:
        return (
          <div className="flex flex-col gap-(--space-5)">
            {line}
            <Overview
              data={data}
              rec={rec}
              onTab={(id) =>
                setTab(talks && (id === "emails" || id === "activity") ? "conversation" : id)
              }
              onReply={read}
            />
          </div>
        );
    }
  };

  if (compact)
    return talking ? (
      <div ref={box} className="@container flex min-h-0 flex-1 flex-col">
        <div className="flex flex-col gap-(--space-2) px-(--space-4) py-(--space-3)">
          <Head data={data} rec={rec} onDo={act} form="line" />
          {stages}
        </div>
        <TabRow tabs={tabs} tab={tab} onTab={setTab} />
        {conversation}
      </div>
    ) : (
      <div ref={box} className="@container relative min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-(--space-4) px-(--space-4) pt-(--space-4) pb-(--space-3)">
          <Head data={data} rec={rec} onDo={act} form="small" />
          <RunLine of={rec.ref} />
          {stages}
        </div>
        <TabRow tabs={tabs} tab={tab} onTab={setTab} />
        <div className="px-(--space-4) pt-(--space-4) pb-(--space-10)">{page()}</div>
      </div>
    );

  const side = cn(
    "relative flex shrink-0 flex-col overflow-y-auto border-hair",
    width < 860 ? "w-72 p-(--space-4)" : "w-80 p-(--space-5)",
  );
  const main = talking ? (
    <div className="@container flex min-w-0 flex-1 flex-col">
      {!wide && <TabRow tabs={tabs} tab={tab} onTab={setTab} />}
      {stages && <div className="px-(--space-5) pt-(--space-3) pb-(--space-1)">{stages}</div>}
      {conversation}
    </div>
  ) : (
    <div className="@container flex min-w-0 flex-1 flex-col">
      <TabRow tabs={tabs} tab={tab} onTab={setTab} />
      <div className="relative min-h-0 flex-1 overflow-y-auto px-(--space-6) pt-(--space-5) pb-(--space-10)">
        <div className="mx-auto flex max-w-3xl flex-col gap-(--space-5)">
          <RunLine of={rec.ref} />
          {form !== "right" && tab === "overview" && stages}
          {page()}
        </div>
      </div>
    </div>
  );
  if (form === "right")
    return (
      <div ref={box} className="flex min-h-0 flex-1 flex-col">
        <div className="@container flex shrink-0 flex-col gap-(--space-4) border-b border-hair px-(--space-6) py-(--space-5)">
          <Head data={data} rec={rec} onDo={act} form="wide" />
          {stages}
        </div>
        <div className="flex min-h-0 flex-1">
          {main}
          <aside aria-label="Details" className={cn(side, "border-l")}>
            <Details key={rec.ref} data={data} rec={rec} />
          </aside>
        </div>
      </div>
    );
  return (
    <div ref={box} className="flex min-h-0 flex-1">
      <aside aria-label="Details" className={cn(side, "gap-(--space-6) border-r")}>
        <Head data={data} rec={rec} onDo={act} form="tall" />
        <Details key={rec.ref} data={data} rec={rec} />
      </aside>
      {main}
      {wide && (
        <aside
          aria-label="Around it"
          className="@container relative flex w-76 shrink-0 flex-col gap-(--space-6) overflow-y-auto border-l border-hair p-(--space-4)"
        >
          <Figures data={data} rec={rec} onTab={setTab} />
          <Part title={rec.kind === "deal" ? "Next steps" : "To do"}>
            <RecordTasks data={data} rec={rec} limit={5} />
          </Part>
          {rec.kind !== "deal" && <Related data={data} rec={rec} kind="deal" title="Deals" />}
          {rec.kind !== "person" && (
            <Related data={data} rec={rec} kind="person" title="Contacts" />
          )}
          <Files data={data} rec={rec} title="Files" onThread={read} />
        </aside>
      )}
    </div>
  );
}

function TabRow({ tabs, tab, onTab }: { tabs: Tab[]; tab: string; onTab: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    row.current
      ?.querySelector("[aria-selected=true]")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [tab]);
  return (
    <div
      ref={row}
      role="tablist"
      aria-label="Parts of the record"
      onKeyDown={(event) => {
        const by = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
        const next = tabs[tabs.findIndex((entry) => entry.id === tab) + by];
        if (!by || !next) return;
        event.preventDefault();
        onTab(next.id);
        row.current?.querySelector<HTMLElement>(`[data-tab="${next.id}"]`)?.focus();
      }}
      className="no-scrollbar sticky top-0 z-10 flex h-[calc(var(--ctl-lg)+4px)] shrink-0 items-stretch gap-(--space-4) overflow-x-auto border-b border-hair bg-panel px-(--space-6) @max-2xl:px-(--space-4)"
    >
      {tabs.map((entry) => {
        const on = entry.id === tab;
        return (
          <button
            key={entry.id}
            type="button"
            role="tab"
            data-tab={entry.id}
            aria-selected={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onTab(entry.id)}
            className={cn(
              "relative flex shrink-0 items-center gap-1.5 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
              on &&
                "font-medium text-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:bg-foreground",
            )}
          >
            {entry.name}
            {entry.count !== undefined && (
              <span className="text-xs font-normal text-text-3 tabular-nums">{entry.count}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}
