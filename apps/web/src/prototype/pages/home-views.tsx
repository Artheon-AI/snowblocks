// PROTOTYPE ONLY. Eight ways to fill Home, picked with the "home" tweak. Home is going to host an
// agent later, so every one of them is a single quiet column and none is a dashboard. Three are
// ours (one line, search and blocks, an empty desk); five follow a product we mapped.
import { ArrowRight, ArrowUp, Bot, Search } from "lucide-react";
import { useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { AGENT, type Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openRecord,
  useActivity,
  useBlocks,
  useInbox,
  useOnline,
  useResume,
  useWorkspace,
} from "../nav";
import { ActorAvatar, BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Kbd } from "../ui/kbd";
import { BLOCK_NOW, MEETINGS, RECENTS, TODAY_INDEX } from "./home-data";
import { DATE, jump, minutesOf, NOW, useNextMeeting } from "./home-parts";
import { isOpen, KIND, sourceName } from "./inbox-data";

// ---------------------------------------------------------------- shared parts

/** Home's one column. `center` hangs it a little above the middle, for the views that are short. */
function Stage({
  width = "max-w-xl",
  center = false,
  children,
}: {
  width?: string;
  center?: boolean;
  children: ReactNode;
}) {
  // Leave room for the account card where it floats over this page's corner.
  const clear = "calc(var(--corner, 0px) + 2.5rem)";
  const style: CSSProperties = { paddingBottom: center ? `max(16vh, ${clear})` : clear };
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div
        style={style}
        className={cn(
          "mx-auto flex min-h-full w-full flex-col gap-8 px-5 pt-10 sm:px-8",
          width,
          center && "justify-center",
        )}
      >
        {children}
      </div>
    </div>
  );
}

const LINK =
  "rounded-sm font-medium text-foreground underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring";

/** What is waiting and what is next, in one sentence. */
function Sentence({ className }: { className?: string }) {
  const { needsYou } = useInbox();
  const next = useNextMeeting();
  return (
    <p className={cn("text-pretty text-muted-foreground", className)}>
      {needsYou.length > 0 ? (
        <button type="button" onClick={() => go("inbox")} className={LINK}>
          {needsYou.length === 1
            ? "1 thing needs you."
            : `${String(needsYou.length)} things need you.`}
        </button>
      ) : (
        "Nothing needs you."
      )}
      {next && (
        <>
          {" "}
          Next is {next.title} at <span className="tabular-nums">{next.start}</span>.
        </>
      )}
    </p>
  );
}

function Label({ children, count }: { children: ReactNode; count?: number }) {
  return (
    <h3 className="flex items-baseline gap-2 px-2 pb-1 text-xs font-medium text-muted-foreground">
      {children}
      {count !== undefined && <span className="font-normal tabular-nums">{count}</span>}
    </h3>
  );
}

/** One row of a list: a mark, a title with a quieter note, and something at the end. */
function Item({
  mark,
  title,
  note,
  end,
  onClick,
}: {
  mark?: ReactNode;
  title: string;
  note?: string;
  end?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex min-h-10 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
    >
      {mark && <span className="flex w-5 shrink-0 justify-center">{mark}</span>}
      <span className="flex min-w-0 flex-1 flex-col @md:flex-row @md:items-baseline @md:gap-2">
        <span className="truncate font-medium">{title}</span>
        {note && <span className="truncate text-[13px] text-muted-foreground">{note}</span>}
      </span>
      {end && <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{end}</span>}
    </button>
  );
}

function useBlockOf() {
  const blocks = useBlocks();
  return (id: string): Block | undefined => blocks.find((block) => block.id === id);
}

function blockOfAt(at: string): string {
  const [head, id] = at.split("/");
  return head === "b" && id ? id : "";
}

/** Work left half done, newest first. */
function ResumeRows({ limit = 3 }: { limit?: number }) {
  const resume = useResume().slice(0, limit);
  const blockOf = useBlockOf();
  if (resume.length === 0) return null;
  return (
    <section className="flex flex-col">
      <Label>Pick up where you left off</Label>
      {resume.map((item) => {
        const block = blockOf(blockOfAt(item.at));
        return (
          <Item
            key={item.title}
            mark={block && <BlockIcon block={block} className="text-muted-foreground" />}
            title={item.title}
            note={item.note}
            end={item.when}
            onClick={() => go(item.at, { peek: item.peek ?? null })}
          />
        );
      })}
    </section>
  );
}

function NeedsYouRows({ limit }: { limit?: number }) {
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  if (needsYou.length === 0) return null;
  const shown = limit === undefined ? needsYou : needsYou.slice(0, limit);
  return (
    <section className="flex flex-col">
      <Label count={needsYou.length}>Needs you</Label>
      {shown.map((item) => {
        const Icon = KIND[item.kind].icon;
        return (
          <Item
            key={item.id}
            mark={
              <Icon
                aria-label={KIND[item.kind].label}
                className={cn(
                  "size-4",
                  isOpen(item) && item.severity === "critical"
                    ? "text-destructive"
                    : "text-warning",
                )}
              />
            }
            title={item.title}
            note={sourceName(blocks, item.block)}
            end={item.when}
            onClick={() => go(`inbox/${item.id}`)}
          />
        );
      })}
    </section>
  );
}

/** Today's meetings that have not started, when the workspace has Booking. */
function useToday() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  if (!blocks.some((block) => block.id === "booking")) return [];
  const now = minutesOf(NOW) ?? 0;
  return (MEETINGS[ws] ?? []).filter(
    (meeting) => meeting.day === TODAY_INDEX && (minutesOf(meeting.start) ?? 0) > now,
  );
}

function TodayRows({ limit }: { limit?: number }) {
  const today = useToday();
  if (today.length === 0) return null;
  return (
    <section className="flex flex-col">
      <Label count={today.length}>Later today</Label>
      {(limit === undefined ? today : today.slice(0, limit)).map((meeting) => (
        <Item
          key={`${meeting.start} ${meeting.title}`}
          mark={<span className="text-xs text-muted-foreground tabular-nums">{meeting.start}</span>}
          title={meeting.title}
          note={meeting.with}
          end={`${String(meeting.minutes)} min`}
          onClick={() => jump(meeting.jump)}
        />
      ))}
    </section>
  );
}

// ---------------------------------------------------------------- ours: one line

export function HomeLine() {
  return (
    <Stage center>
      <header className="flex flex-col gap-2 px-2">
        <h2 className="text-2xl font-semibold tracking-tight">{DATE}</h2>
        <Sentence className="text-base" />
      </header>
      <ResumeRows />
    </Stage>
  );
}

// ---------------------------------------------------------------- ours: search and blocks

function SearchField({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => openOverlay("palette")}
      className="flex h-12 w-full items-center gap-3 rounded-xl border bg-background px-4 text-left text-[15px] text-muted-foreground shadow-xs outline-none hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Search className="size-4 shrink-0" />
      <span className="truncate">{label}</span>
      <Kbd className="ml-auto">⌘K</Kbd>
    </button>
  );
}

export function HomeSearch() {
  const blocks = useBlocks();
  const { workspace } = useWorkspace();
  const { needsYou } = useInbox();
  return (
    <Stage center width="max-w-2xl">
      <SearchField label={`Search ${workspace.name} or jump to a page`} />
      <ul className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-x-1 gap-y-3">
        {blocks.map((block) => {
          const count = needsYou.filter((item) => item.block === block.id).length;
          return (
            <li key={block.id}>
              <button
                type="button"
                onClick={() => openBlock(block)}
                className="group flex w-full flex-col items-center gap-2 rounded-lg p-2 outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="relative">
                  <BlockIcon block={block} variant="tile" size="lg" />
                  {count > 0 && (
                    <span className="absolute -right-1.5 -bottom-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums ring-2 ring-background">
                      {count}
                    </span>
                  )}
                </span>
                <span className="flex max-w-full items-start gap-1 text-center text-[13px] leading-tight">
                  <span className="line-clamp-2">{block.name}</span>
                  {block.kind === "external" && <OpensOutside className="mt-px" />}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Stage>
  );
}

// ---------------------------------------------------------------- ours: an empty desk

const KEYS: { keys: string[]; does: string }[] = [
  { keys: ["⌘", "K"], does: "Search or jump anywhere" },
  { keys: ["G", "I"], does: "Open the Inbox" },
  { keys: ["⌘", "⌥", "↓"], does: "Next block" },
  { keys: ["⌥", "↓"], does: "Next page in the block" },
  { keys: ["⌘", "["], does: "Back" },
];

export function HomeBlank() {
  const { workspace } = useWorkspace();
  return (
    <Stage center width="max-w-sm">
      <div className="flex flex-col items-center gap-3 text-center">
        <WorkspaceAvatar workspace={workspace} size="lg" className="size-12 rounded-xl text-base" />
        <div className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold tracking-tight">{workspace.name}</h2>
          <Sentence className="text-sm" />
        </div>
      </div>
      <dl className="flex flex-col gap-2.5 text-[13px] text-muted-foreground">
        {KEYS.map((row) => (
          <div key={row.does} className="flex items-center justify-between gap-6">
            <dt>{row.does}</dt>
            <dd className="flex shrink-0 gap-1">
              {row.keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
            </dd>
          </div>
        ))}
      </dl>
    </Stage>
  );
}

// ---------------------------------------------------------------- Attio, Linear: a composer

const PROMPTS = [
  "How can I import my CRM data into Snowblocks?",
  "Draft a reply to Tomás Ferreira",
  "Which deals went quiet this month?",
  "What changed since yesterday?",
];

/**
 * Attio opens Home on Ask Attio; Linear opens a new workspace on its agent composer. V1 has no
 * agent inside Snowblocks, so sending hands the prompt to the person's own agent. Later the
 * answer arrives here.
 */
export function HomeAsk() {
  const [text, setText] = useState("");
  const online = useOnline();
  const send = () => {
    if (text.trim() === "") return;
    toast(`Copied for ${AGENT.name}`, {
      description: "Paste it into your agent. It works in this workspace through Snowblocks MCP.",
      id: "ask",
    });
    setText("");
  };
  return (
    <Stage center width="max-w-2xl">
      <h2 className="px-1 text-2xl font-semibold tracking-tight">What do you want to get done?</h2>
      <div className="flex flex-col gap-3">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
          className="flex flex-col rounded-xl border bg-background shadow-xs focus-within:border-foreground/25"
        >
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                send();
              }
            }}
            rows={3}
            aria-label="Ask your agent"
            placeholder="Ask about this workspace, or describe something to do"
            className="w-full resize-none bg-transparent px-4 pt-3.5 text-[15px] outline-none placeholder:text-muted-foreground"
          />
          <div className="flex items-center gap-2 px-3 pb-3">
            <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
              <Bot className="size-3.5 shrink-0" />
              <span className="truncate">
                {AGENT.name}, {online ? `active ${AGENT.lastSeen}` : "offline"}
              </span>
            </span>
            <Button
              type="submit"
              size="icon-sm"
              aria-label="Hand to your agent"
              disabled={text.trim() === ""}
              className="ml-auto rounded-full"
            >
              <ArrowUp />
            </Button>
          </div>
        </form>
        <ul className="flex flex-wrap gap-1.5">
          {PROMPTS.map((prompt) => (
            <li key={prompt}>
              <button
                type="button"
                onClick={() => setText(prompt)}
                className="rounded-full border px-3 py-1 text-[13px] text-muted-foreground outline-none hover:bg-muted/70 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
              >
                {prompt}
              </button>
            </li>
          ))}
        </ul>
      </div>
      <div className="flex flex-col gap-6">
        <NeedsYouRows limit={3} />
        <TodayRows limit={2} />
      </div>
    </Stage>
  );
}

// ---------------------------------------------------------------- Notion: greeting and recents

export function HomeRecents() {
  const ws = useProto((s) => s.ws);
  const { instance } = useWorkspace();
  const blockOf = useBlockOf();
  const recents = (RECENTS[ws] ?? []).filter((item) => blockOf(item.block)).slice(0, 6);
  const first = instance.account.name.split(" ")[0] ?? instance.account.name;
  return (
    <Stage width="max-w-3xl">
      <header className="flex flex-col items-center gap-2 pt-6 text-center">
        <h2 className="text-2xl font-semibold tracking-tight">Good morning, {first}</h2>
        <Sentence className="text-sm" />
      </header>
      {recents.length > 0 && (
        <section className="flex flex-col gap-1">
          <Label>Recently visited</Label>
          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {recents.map((item) => {
              const block = blockOf(item.block);
              return (
                <li key={`${item.block} ${item.title}`}>
                  <button
                    type="button"
                    onClick={() => jump(item.jump)}
                    className="flex h-full w-full flex-col gap-3 rounded-xl border p-3 text-left outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    {block && <BlockIcon block={block} variant="tile" size="sm" />}
                    <span className="flex min-w-0 flex-col gap-0.5">
                      <span className="truncate text-[13px] font-medium">{item.title}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {block?.name}, {item.when}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}
      <TodayRows />
    </Stage>
  );
}

// ---------------------------------------------------------------- Linear: my work

export function HomeWork() {
  return (
    <Stage width="max-w-3xl">
      <header className="flex flex-col gap-1 px-2">
        <h2 className="text-lg font-semibold tracking-tight">{DATE}</h2>
      </header>
      <NeedsYouRows />
      <TodayRows />
      <ResumeRows limit={6} />
    </Stage>
  );
}

// ---------------------------------------------------------------- Discord: active now

export function HomeActive() {
  const activity = useActivity();
  const online = useOnline();
  // One row per actor: the latest thing each has done.
  const latest = activity.filter(
    (item, index) => activity.findIndex((other) => other.who.name === item.who.name) === index,
  );
  const active = latest.filter((item) => item.when !== "Yesterday");
  const earlier = latest.filter((item) => item.when === "Yesterday");
  const row = (item: (typeof latest)[number]) => (
    <button
      key={item.id}
      type="button"
      onClick={() => (item.record ? openRecord(item.record) : go("inbox"))}
      className="flex min-h-12 w-full min-w-0 items-center gap-3 rounded-lg px-2 py-1.5 text-left outline-none hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="relative shrink-0">
        <ActorAvatar who={item.who} />
        {item.who.type === "agent" && (
          <span
            aria-hidden
            className={cn(
              "absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full border-2 border-background",
              online ? "bg-success" : "bg-muted-foreground",
            )}
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col leading-snug">
        <span className="truncate text-sm font-medium">{item.who.name}</span>
        <span className="truncate text-[13px] text-muted-foreground">
          {item.text.charAt(0).toUpperCase()}
          {item.text.slice(1)}
        </span>
      </span>
      <span className="shrink-0 text-xs text-muted-foreground tabular-nums">{item.when}</span>
    </button>
  );
  return (
    <Stage width="max-w-2xl">
      {latest.length === 0 && (
        <p className="px-2 text-sm text-muted-foreground">
          It is quiet. When your agent, an automation or a teammate changes something, it shows
          here.
        </p>
      )}
      {active.length > 0 && (
        <section className="flex flex-col">
          <Label count={active.length}>Active today</Label>
          {active.map(row)}
        </section>
      )}
      {earlier.length > 0 && (
        <section className="flex flex-col">
          <Label count={earlier.length}>Earlier</Label>
          {earlier.map(row)}
        </section>
      )}
    </Stage>
  );
}

// ---------------------------------------------------------------- n8n, HighLevel: one row a block

const TONE = { warning: "bg-warning", critical: "bg-destructive" } as const;

export function HomeBlocks() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  return (
    <Stage width="max-w-4xl">
      <header className="flex flex-col gap-1.5 px-2">
        <h2 className="text-lg font-semibold tracking-tight">{DATE}</h2>
        <Sentence className="text-sm" />
      </header>
      <ul className="flex flex-col divide-y rounded-xl border">
        {blocks.map((block) => {
          const now = BLOCK_NOW[ws]?.[block.id];
          const count = needsYou.filter((item) => item.block === block.id).length;
          const fact = now?.facts.find((entry) => entry.tone) ?? now?.facts[0];
          return (
            <li key={block.id}>
              <button
                type="button"
                onClick={() => (now ? jump(now.next.jump) : openBlock(block))}
                className="group flex min-h-12 w-full min-w-0 items-center gap-3 px-3 py-2 text-left text-sm outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <BlockIcon block={block} className="text-muted-foreground" />
                <span className="w-28 shrink-0 truncate font-medium">{block.name}</span>
                <span className="flex min-w-0 flex-1 items-baseline gap-1.5">
                  {now?.figure && <span className="font-semibold tabular-nums">{now.figure}</span>}
                  <span className="truncate text-muted-foreground">
                    {now?.headline ?? block.about}
                  </span>
                </span>
                {fact && (
                  <span className="hidden min-w-0 flex-1 items-center gap-2 text-[13px] text-muted-foreground @3xl/body:flex">
                    {fact.tone && (
                      <span
                        aria-hidden
                        className={cn("size-1.5 shrink-0 rounded-full", TONE[fact.tone])}
                      />
                    )}
                    <span className="truncate">{fact.text}</span>
                  </span>
                )}
                {count > 0 && (
                  <span className="grid h-4 min-w-4 shrink-0 place-items-center rounded-full bg-primary px-1 text-[10px] leading-none font-semibold text-primary-foreground tabular-nums">
                    {count}
                  </span>
                )}
                {block.kind === "external" ? (
                  <OpensOutside />
                ) : (
                  <ArrowRight className="size-3.5 shrink-0 text-muted-foreground opacity-0 group-hover:opacity-100" />
                )}
              </button>
            </li>
          );
        })}
      </ul>
    </Stage>
  );
}
