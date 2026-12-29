// PROTOTYPE ONLY. The page of a company, a contact or a deal. It is a full page or the side
// view beside one, and shows the same in both. With room for them the details stand at its right,
// and in the side view and other narrow places they are a tab.
import { Maximize2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { closePeek, openRecord, useDevice, usePlace } from "../../../nav";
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
import { Details } from "./details";
import { Emails } from "./emails";
import { Files, filesOf } from "./files";
import { Meetings } from "./meetings";
import { noteFor, RecordNotes, startNote } from "./notes";
import { Overview } from "./overview";
import { Related } from "./related";
import { Stages } from "./stages";
import { TabRow, type Tab } from "./tab-row";
import { RecordTasks } from "./tasks";

type Mode = "peek" | "page";

/** The tabs of the page. */
function tabsOf(data: Data, rec: Rec, compact: boolean): Tab[] {
  const near = around(data, rec.ref);
  const tab = (id: string, name: string, count?: number): Tab => ({
    id,
    name,
    ...(count ? { count } : {}),
  });
  return [
    tab("overview", "Overview"),
    ...(compact ? [tab("details", "Details")] : []),
    tab("activity", "Activity"),
    ...(rec.kind === "person" ? [] : [tab("contacts", "Contacts", near.contacts.length)]),
    ...(rec.kind === "deal" ? [] : [tab("deals", "Deals", near.deals.length)]),
    tab("emails", "Emails", new Set(near.emails.map((mail) => mail.thread)).size),
    tab("meetings", "Meetings", near.meetings.length),
    tab("notes", "Notes", near.notes.length),
    tab("tasks", "Tasks", near.tasks.filter((task) => !task.done).length),
    tab("files", "Files", filesOf(data, rec).length),
  ];
}

export default function CrmRecord({ recordRef, mode }: { recordRef: string; mode: Mode }) {
  const data = useCrm();
  const place = usePlace();
  const rec = recordIn(data, recordRef);
  const phone = useDevice() === "phone";
  // The page beside a side view has the keys already.
  useCrmKeys(place.kind === "block" ? (place.section ?? "companies") : "companies");
  if (!rec) return null;
  if (mode === "page") return <Body data={data} rec={rec} mode={mode} />;
  return (
    <div className={cn("flex flex-col bg-panel", phone ? "h-[88dvh] flex-none" : "min-h-0 flex-1")}>
      <div className="flex h-(--head-h) shrink-0 items-center gap-1 border-b border-hair px-(--space-3)">
        <Stepper of={rec.ref} />
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open the full page"
            title="Open the full page"
            onClick={() => openRecord(rec.ref)}
          >
            <Maximize2 />
          </Button>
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
  const [width, setWidth] = useState(mode === "peek" ? 500 : 1000);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    setWidth(element.clientWidth);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  // However wide somebody drags it, the side view stays one column.
  const compact = mode === "peek" || width < 700;
  const wanted = useTweak("crmTab");
  const tabs = tabsOf(data, rec, compact);
  const first = tabs[0]?.id ?? "overview";
  const tab = tabs.find((entry) => entry.id === wanted)?.id ?? first;
  /** What is being written in the tab that is open. */
  const [writing, setWriting] = useState<"email" | "call" | null>(null);
  const [thread, setThread] = useState<string | null>(null);
  const setTab = (id: string) => setTweak("crmTab", id === first ? "" : id);

  const act = (doing: Do) => {
    if (doing === "task") {
      if (tab !== "overview" && tab !== "tasks") setTab("tasks");
      requestAnimationFrame(() => {
        requestAnimationFrame(() =>
          box.current?.querySelector<HTMLElement>("[data-crm-task]")?.focus(),
        );
      });
    } else if (doing === "note") {
      setTab("notes");
      startNote(rec);
    } else {
      setTab(doing === "email" ? "emails" : "meetings");
      setWriting(doing);
    }
  };
  /** One conversation, open where it can be answered. */
  const read = (id: string) => {
    setThread(id);
    setTab("emails");
  };
  const latest = useRef(act);
  useEffect(() => {
    latest.current = act;
  });
  useEffect(() => {
    const listen = (event: Event) => {
      // With a side view open, the keys are for what it shows.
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
            writing={writing === "email"}
            onWriting={(on) => setWriting(on ? "email" : null)}
            onLog={() => act("call")}
          />
        );
      case "meetings":
        return (
          <Meetings
            data={data}
            rec={rec}
            logging={writing === "call"}
            onLogging={(on) => setWriting(on ? "call" : null)}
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
            <Overview data={data} rec={rec} beside={!compact} onTab={setTab} onReply={read} />
          </div>
        );
    }
  };

  if (compact)
    return (
      <div
        ref={box}
        data-keep={mode === "peek" ? "beside" : "record"}
        className="@container relative min-h-0 flex-1 overflow-y-auto"
      >
        <div className="flex flex-col gap-(--space-5) px-(--space-5) pt-(--space-6) pb-(--space-4)">
          <Head data={data} rec={rec} mode={mode} onDo={act} />
          <RunLine of={rec.ref} />
          {stages}
        </div>
        <TabRow tabs={tabs} tab={tab} onTab={setTab} />
        <div className="px-(--space-5) pt-(--space-6) pb-(--space-10)">{page()}</div>
      </div>
    );
  return (
    <div ref={box} className="flex min-h-0 flex-1 flex-col">
      <div className="@container flex shrink-0 flex-col gap-(--space-4) border-b border-hair px-(--space-6) py-(--space-5)">
        <Head data={data} rec={rec} mode={mode} onDo={act} wide />
        {stages}
      </div>
      <div className="flex min-h-0 flex-1">
        <div className="@container flex min-w-0 flex-1 flex-col">
          <TabRow tabs={tabs} tab={tab} onTab={setTab} wide />
          <div
            data-keep="record"
            className="relative min-h-0 flex-1 overflow-y-auto px-(--space-6) pt-(--space-5) pb-(--space-10)"
          >
            <div className="mx-auto flex max-w-3xl flex-col gap-(--space-5)">
              <RunLine of={rec.ref} />
              {page()}
            </div>
          </div>
        </div>
        <aside
          aria-label="Details"
          data-keep="details"
          className={cn(
            "relative flex shrink-0 flex-col overflow-y-auto border-l border-hair",
            width < 860 ? "w-72 p-(--space-4)" : "w-80 p-(--space-5)",
          )}
        >
          <Details key={rec.ref} data={data} rec={rec} />
        </aside>
      </div>
    </div>
  );
}
