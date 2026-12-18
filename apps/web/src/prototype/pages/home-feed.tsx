// PROTOTYPE ONLY. Home variation "feed" ("What changed"): cross-block activity and audit stream
// showing what your agent, teammates and automations changed since your last visit.
import { AlertCircle, AlertTriangle, ArrowRight } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { useBlocks } from "../nav";
import { ActorAvatar, BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { CHANGES, LAST_SEEN, type Change } from "./home-data";
import {
  HomeCanvas,
  jump,
  Lead,
  QuietWorkspaceFallback,
  RowButton,
  SectionHead,
} from "./home-parts";

type ActorFilter = "all" | Change["who"]["type"];

const ACTOR_FILTERS: { id: ActorFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "agent", label: "Agent" },
  { id: "person", label: "Teammates" },
  { id: "automation", label: "Automations" },
];

const DAYS: Change["day"][] = ["Today", "Yesterday", "Monday"];

export default function HomeFeed() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const [actor, setActor] = useState<ActorFilter>("all");
  const [onlyAttention, setOnlyAttention] = useState(false);

  const installed = new Set(blocks.map((block) => block.id));
  const blockById = new Map(blocks.map((block) => [block.id, block]));
  const allChanges = (CHANGES[ws] ?? []).filter((change) => installed.has(change.block));

  const attentionCount = allChanges.filter((change) => change.tone !== undefined).length;
  const todayCount = allChanges.filter((change) => change.day === "Today").length;

  const filtered = allChanges.filter((change) => {
    if (actor !== "all" && change.who.type !== actor) return false;
    if (onlyAttention && !change.tone) return false;
    return true;
  });

  // Group changes by named record (`change.on`) for the "Most changed" side list.
  const recordCounts = new Map<
    string,
    { name: string; count: number; block: string; jump: Change["jump"] }
  >();
  for (const change of allChanges) {
    if (!change.on) continue;
    const existing = recordCounts.get(change.on);
    if (existing) existing.count += 1;
    else {
      recordCounts.set(change.on, {
        name: change.on,
        count: 1,
        block: change.block,
        jump: change.jump,
      });
    }
  }
  const activeRecords = [...recordCounts.values()].sort((a, b) => b.count - a.count).slice(0, 5);

  const byActor = [
    {
      id: "agent" as const,
      label: "Your agent",
      count: allChanges.filter((change) => change.who.type === "agent").length,
    },
    {
      id: "person" as const,
      label: "Teammates",
      count: allChanges.filter((change) => change.who.type === "person").length,
    },
    {
      id: "automation" as const,
      label: "Automations",
      count: allChanges.filter((change) => change.who.type === "automation").length,
    },
  ].filter((entry) => entry.count > 0);

  return (
    <HomeCanvas maxWidth="max-w-[74rem]">
      <Lead
        note={
          allChanges.length > 0 ? (
            <span>
              {todayCount} {todayCount === 1 ? "change" : "changes"} since {LAST_SEEN}.
            </span>
          ) : undefined
        }
      />

      {allChanges.length === 0 ? (
        <QuietWorkspaceFallback
          blocks={blocks}
          reason={
            blocks.every((block) => block.kind === "external")
              ? "Changes made inside external apps are not streamed into Snowblocks. Add a native block to see activity from your team, agent and automations here."
              : "No changes have been recorded in this workspace yet."
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-x-10 gap-y-8 @4xl:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="flex min-w-0 flex-col gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <ToggleGroup
                aria-label="Filter changes by who made them"
                variant="outline"
                size="sm"
                spacing={0}
                value={[actor]}
                onValueChange={(next) => {
                  const chosen = next[0] as ActorFilter | undefined;
                  if (chosen) setActor(chosen);
                }}
              >
                {ACTOR_FILTERS.map((entry) => {
                  const count =
                    entry.id === "all"
                      ? allChanges.length
                      : allChanges.filter((change) => change.who.type === entry.id).length;
                  if (entry.id !== "all" && count === 0) return null;
                  return (
                    <ToggleGroupItem
                      key={entry.id}
                      value={entry.id}
                      className="gap-1.5 px-2.5 text-xs"
                    >
                      {entry.label}
                      <span className="text-muted-foreground tabular-nums">{count}</span>
                    </ToggleGroupItem>
                  );
                })}
              </ToggleGroup>

              {attentionCount > 0 && (
                <Button
                  variant={onlyAttention ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => setOnlyAttention((current) => !current)}
                  className={cn("gap-1.5 text-xs font-normal", onlyAttention && "font-medium")}
                >
                  <span className="size-1.5 rounded-full bg-warning" aria-hidden />
                  Needs attention
                  <span className="text-muted-foreground tabular-nums">{attentionCount}</span>
                </Button>
              )}
            </div>

            {filtered.length === 0 ? (
              <div className="flex flex-col items-start gap-2 rounded-xl border border-dashed px-4 py-6 text-sm text-muted-foreground">
                <p>No changes match these filters.</p>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setActor("all");
                    setOnlyAttention(false);
                  }}
                >
                  Clear filters
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-7">
                {DAYS.map((day) => {
                  const items = filtered.filter((change) => change.day === day);
                  if (items.length === 0) return null;
                  return (
                    <section key={day} className="flex flex-col gap-1.5">
                      <SectionHead title={day} count={items.length} />
                      <ul className="flex flex-col">
                        {items.map((change) => (
                          <ChangeRow
                            key={change.id}
                            change={change}
                            block={blockById.get(change.block)}
                          />
                        ))}
                      </ul>
                    </section>
                  );
                })}
              </div>
            )}
          </div>

          <aside className="flex flex-col gap-6">
            {byActor.length > 0 && (
              <section className="flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
                <h3 className="text-[13px] font-semibold tracking-tight">Who made changes</h3>
                <ul className="flex flex-col gap-0.5">
                  {byActor.map((entry) => {
                    const active = actor === entry.id;
                    return (
                      <li key={entry.id}>
                        <button
                          type="button"
                          onClick={() => setActor(active ? "all" : entry.id)}
                          className={cn(
                            "-mx-2 flex w-[calc(100%+1rem)] items-center justify-between rounded-lg px-2 py-1.5 text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
                            active
                              ? "bg-muted font-medium text-foreground"
                              : "text-muted-foreground hover:bg-muted/60 hover:text-foreground",
                          )}
                        >
                          <span>{entry.label}</span>
                          <span className="font-medium tabular-nums">{entry.count}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {activeRecords.length > 0 && (
              <section className="flex flex-col gap-2">
                <SectionHead title="Most changed" count={activeRecords.length} />
                <ul className="flex flex-col">
                  {activeRecords.map((entry) => {
                    const block = blockById.get(entry.block);
                    return (
                      <li key={entry.name}>
                        <RowButton onClick={() => jump(entry.jump)} className="items-center py-2">
                          {block && <BlockIcon block={block} variant="tile" size="sm" />}
                          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span className="truncate text-[13px] font-medium">{entry.name}</span>
                            <span className="text-xs text-muted-foreground tabular-nums">
                              {entry.count} {entry.count === 1 ? "change" : "changes"}
                            </span>
                          </span>
                          <ArrowRight
                            className="size-3.5 shrink-0 text-muted-foreground"
                            aria-hidden
                          />
                        </RowButton>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </aside>
        </div>
      )}
    </HomeCanvas>
  );
}

function ChangeRow({ change, block }: { change: Change; block: Block | undefined }) {
  return (
    <li>
      <RowButton onClick={() => jump(change.jump)} className="gap-2.5 py-2.5">
        <span className="mt-0.5 shrink-0">
          <ActorAvatar who={change.who} size="sm" />
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-[13px] leading-5">
            <span className="font-medium">{change.who.name}</span> {change.text}
          </span>
          {change.detail && (
            <span
              className={cn(
                "flex items-start gap-1.5 text-xs leading-relaxed",
                change.tone === "critical"
                  ? "text-destructive"
                  : change.tone === "warning"
                    ? "text-warning"
                    : "text-muted-foreground",
              )}
            >
              {change.tone === "critical" ? (
                <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              ) : change.tone === "warning" ? (
                <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              ) : null}
              <span>{change.detail}</span>
            </span>
          )}
          {block && (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <BlockIcon block={block} className="size-3 shrink-0" />
              <span>{block.name}</span>
            </span>
          )}
        </span>
        <time className="shrink-0 pt-0.5 text-xs text-muted-foreground tabular-nums">
          {change.time}
        </time>
      </RowButton>
    </li>
  );
}
