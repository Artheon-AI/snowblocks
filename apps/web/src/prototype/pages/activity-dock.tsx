// PROTOTYPE ONLY. The right dock: what people, the person's own agent and automations did.
// It is a log, never a notification. The agent is external and works through Snowblocks MCP.
import { Bot } from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { AGENT, findRecord, type ActivityItem } from "../data";
import { openRecord, openSettings, useActivity } from "../nav";
import { ActorAvatar } from "../shared/identity";
import { useProto } from "../state";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";
import { agentChange } from "./record-data";

const FILTERS = [
  { id: "all", label: "All" },
  { id: "agent", label: "Your agent" },
  { id: "person", label: "People" },
  { id: "automation", label: "Automations" },
] as const;

type FilterId = (typeof FILTERS)[number]["id"];

const NOTHING: Record<FilterId, string> = {
  all: "Nothing has happened in this workspace yet.",
  agent: `${AGENT.name} has not changed anything here yet.`,
  person: "No teammate has changed anything here yet.",
  automation: "No automation has run here yet.",
};

export default function ActivityDock() {
  const [filter, setFilter] = useState<FilterId>("all");
  const ws = useProto((s) => s.ws);
  const touched = useProto((s) => s.agentTouched);
  const activity = useActivity();

  // Changes the agent made in this session (the simulation) come first.
  const simulated: ActivityItem[] = touched.flatMap((ref) => {
    const record = findRecord(ws, ref);
    const change = record ? agentChange(record) : null;
    if (!record || !change) return [];
    return [
      {
        id: `sim-${ref}`,
        ws,
        who: { type: "agent", name: AGENT.name },
        text: `changed ${change.label} on ${record.title}`,
        record: ref,
        block: record.block,
        when: "Just now",
      },
    ];
  });
  const items = [...simulated.reverse(), ...activity].filter(
    (item) => filter === "all" || item.who.type === filter,
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-12 shrink-0 items-center border-b px-4">
        <h2 className="text-sm font-medium">Activity</h2>
      </div>
      <div className="shrink-0 overflow-x-auto border-b px-2 py-1.5 no-scrollbar">
        <ToggleGroup
          aria-label="Show activity from"
          value={[filter]}
          onValueChange={(next) => {
            const id = FILTERS.find((entry) => entry.id === next[0])?.id;
            setFilter(id ?? "all");
          }}
          spacing={0.5}
        >
          {FILTERS.map((entry) => (
            <ToggleGroupItem
              key={entry.id}
              value={entry.id}
              className="h-6 min-w-0 px-1.5 text-xs font-medium text-muted-foreground aria-pressed:text-foreground"
            >
              {entry.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
        {items.length === 0 ? (
          <p className="px-2.5 py-3 text-[13px] text-muted-foreground">{NOTHING[filter]}</p>
        ) : (
          <ol className="flex flex-col gap-px">
            {items.map((item) => {
              const body = (
                <>
                  <ActorAvatar who={item.who} size="sm" className="mt-px" />
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-[13px] leading-snug">
                      <span className="font-medium">{item.who.name}</span> {item.text}
                    </span>
                    <time className="text-xs text-muted-foreground tabular-nums">{item.when}</time>
                  </span>
                </>
              );
              const row = "flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left";
              return (
                <li key={item.id}>
                  {item.record ? (
                    <button
                      type="button"
                      onClick={() => item.record && openRecord(item.record)}
                      className={cn(
                        row,
                        "outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
                      )}
                    >
                      {body}
                    </button>
                  ) : (
                    <div className={row}>{body}</div>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </div>
      <p className="flex shrink-0 items-start gap-2 border-t px-4 py-3 text-xs leading-relaxed text-muted-foreground">
        <Bot className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        <span>
          {AGENT.name} works through Snowblocks MCP.{" "}
          <button
            type="button"
            onClick={() => openSettings("you/agents")}
            className="rounded-sm font-medium text-foreground underline-offset-3 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            Manage
          </button>
        </span>
      </p>
    </div>
  );
}
