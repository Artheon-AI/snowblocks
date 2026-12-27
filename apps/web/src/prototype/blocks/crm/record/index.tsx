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
import { around } from "../derive";
import { Stepper } from "../header";
import { useCrmKeys } from "../keys";
import { recordIn, useCrm, type Data, type Rec } from "../model";
import { Head } from "./actions";
import { Activity } from "./activity";
import { Details, Part } from "./details";
import { Emails } from "./emails";
import { Files } from "./files";
import { Meetings } from "./meetings";
import { RecordNotes, startNote } from "./notes";
import { Overview } from "./overview";
import { Related } from "./related";
import { Stages } from "./stages";
import { RecordTasks } from "./tasks";

type Mode = "peek" | "page" | "modal";
type Tab = { id: string; name: string; count?: number };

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
    tab("files", "Files", near.files.length),
  ];
}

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
      <Body data={data} rec={rec} mode={mode} />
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
  const layout = useTweak("crmRecord");
  const middle = layout === "middle" && width >= 980;
  const wanted = useTweak("crmTab");
  const tabs = tabsOf(data, rec, compact);
  const tab = tabs.find((entry) => entry.id === wanted)?.id ?? "overview";
  const [writing, setWriting] = useState(false);
  const setTab = (id: string) => setTweak("crmTab", id === "overview" ? "" : id);

  const act = (what: "email" | "note" | "task") => {
    if (what === "email") {
      setTab("emails");
      setWriting(true);
    } else if (what === "note") {
      setTab("notes");
      startNote(rec);
    } else {
      if (tab !== "overview" && tab !== "tasks") setTab("tasks");
      requestAnimationFrame(() => {
        requestAnimationFrame(() =>
          box.current?.querySelector<HTMLElement>("[data-crm-task]")?.focus(),
        );
      });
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
      latest.current((event as CustomEvent<"email" | "note" | "task">).detail);
    };
    window.addEventListener("crm-do", listen);
    return () => window.removeEventListener("crm-do", listen);
  }, [mode]);

  const head = <Head data={data} rec={rec} onDo={act} compact={compact} />;
  const stages = rec.kind === "deal" && <Stages data={data} rec={rec} />;
  const content = (
    <TabPage
      data={data}
      rec={rec}
      tab={tab}
      onTab={setTab}
      writing={writing}
      onWriting={setWriting}
    />
  );

  if (compact)
    return (
      <div ref={box} className="@container min-h-0 flex-1 overflow-y-auto">
        <div className="flex flex-col gap-(--space-4) px-(--space-4) pt-(--space-4) pb-(--space-3)">
          {head}
          {stages}
        </div>
        <TabRow tabs={tabs} tab={tab} onTab={setTab} />
        <div className="px-(--space-4) py-(--space-4)">{content}</div>
      </div>
    );

  const aside = (
    <aside
      aria-label="Details"
      className={cn(
        "flex w-80 shrink-0 flex-col gap-(--space-6) overflow-y-auto border-hair p-(--space-5)",
        layout === "right" ? "order-last border-l" : "border-r",
        width < 860 && "w-72 p-(--space-4)",
      )}
    >
      {head}
      <Details data={data} rec={rec} />
    </aside>
  );
  if (middle)
    return (
      <div ref={box} className="flex min-h-0 flex-1">
        {aside}
        <Conversation
          data={data}
          rec={rec}
          tab={tab}
          onTab={setTab}
          writing={writing}
          onWriting={setWriting}
        />
        <aside
          aria-label="Related"
          className="@container flex w-72 shrink-0 flex-col gap-(--space-7) overflow-y-auto border-l border-hair p-(--space-4)"
        >
          {rec.kind === "deal" && (
            <Part title="Next steps">
              <RecordTasks data={data} rec={rec} limit={4} />
            </Part>
          )}
          {rec.kind !== "deal" && (
            <Part title="To do">
              <RecordTasks data={data} rec={rec} limit={4} />
            </Part>
          )}
          {rec.kind !== "deal" && (
            <Part title="Deals">
              <Related data={data} rec={rec} kind="deal" />
            </Part>
          )}
          {rec.kind !== "person" && (
            <Part title="Contacts">
              <Related data={data} rec={rec} kind="person" />
            </Part>
          )}
          <Part title="Files">
            <Files data={data} rec={rec} />
          </Part>
        </aside>
      </div>
    );
  return (
    <div ref={box} className="flex min-h-0 flex-1">
      {aside}
      <div className="@container flex min-w-0 flex-1 flex-col">
        <TabRow tabs={tabs} tab={tab} onTab={setTab} />
        <div className="min-h-0 flex-1 overflow-y-auto px-(--space-6) py-(--space-5)">
          <div className="mx-auto flex max-w-3xl flex-col gap-(--space-6)">
            {tab === "overview" && stages}
            {content}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Mail, notes and changes in the middle, the way a shared inbox has them. */
function Conversation({
  data,
  rec,
  tab,
  onTab,
  writing,
  onWriting,
}: {
  data: Data;
  rec: Rec;
  tab: string;
  onTab: (tab: string) => void;
  writing: boolean;
  onWriting: (on: boolean) => void;
}) {
  const tabs = tabsOf(data, rec, false).filter((entry) =>
    ["activity", "emails", "meetings", "notes"].includes(entry.id),
  );
  const shown = tabs.some((entry) => entry.id === tab) ? tab : "activity";
  return (
    <div className="@container flex min-w-0 flex-1 flex-col">
      <TabRow tabs={tabs} tab={shown} onTab={onTab} />
      <div className="min-h-0 flex-1 overflow-y-auto px-(--space-6) py-(--space-5)">
        <div className="mx-auto flex max-w-2xl flex-col gap-(--space-6)">
          {rec.kind === "deal" && <Stages data={data} rec={rec} />}
          <TabPage
            data={data}
            rec={rec}
            tab={shown}
            onTab={onTab}
            writing={writing}
            onWriting={onWriting}
          />
        </div>
      </div>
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

function TabPage({
  data,
  rec,
  tab,
  onTab,
  writing,
  onWriting,
}: {
  data: Data;
  rec: Rec;
  tab: string;
  onTab: (tab: string) => void;
  writing: boolean;
  onWriting: (on: boolean) => void;
}) {
  switch (tab) {
    case "details":
      return <Details data={data} rec={rec} />;
    case "activity":
      return <Activity key={rec.ref} data={data} rec={rec} onTab={onTab} />;
    case "contacts":
      return <Related data={data} rec={rec} kind="person" />;
    case "deals":
      return <Related data={data} rec={rec} kind="deal" />;
    case "emails":
      return <Emails key={rec.ref} data={data} rec={rec} writing={writing} onWriting={onWriting} />;
    case "meetings":
      return <Meetings data={data} rec={rec} />;
    case "notes":
      return <RecordNotes data={data} rec={rec} />;
    case "tasks":
      return <RecordTasks data={data} rec={rec} />;
    case "files":
      return <Files data={data} rec={rec} />;
    default:
      return <Overview data={data} rec={rec} onTab={onTab} />;
  }
}
