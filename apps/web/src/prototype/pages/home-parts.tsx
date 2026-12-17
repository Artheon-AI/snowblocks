// PROTOTYPE ONLY. Pieces the three Home variants share. The day is static: it is always this
// Wednesday morning in the synthetic data.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { TODAY, type Block } from "../data";
import { go, useBlocks, useInbox, useWorkspace } from "../nav";
import { WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";

export const NOW = "10:26";
export const DATE = "Wednesday 16 December";

/** Minutes since midnight for "09:02", "12 min ago" and "1 hour ago". Null when not today. */
export function minutesOf(when: string): number | null {
  const clock = /^(\d{1,2}):(\d{2})$/.exec(when);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2]);
  const now = minutesOf(NOW) ?? 0;
  if (when === "Now" || when === "Just now") return now;
  const ago = /^(\d+) (min|hour)s? ago$/.exec(when);
  if (ago) return now - Number(ago[1]) * (ago[2] === "hour" ? 60 : 1);
  return null;
}

export function clock(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

export type AgendaItem = {
  time: string;
  title: string;
  where: string;
  record: string | undefined;
  block: Block;
  upcoming: boolean;
};

/** Today's agenda, only where the workspace has the block an entry lives in. */
export function useAgenda(): AgendaItem[] {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  if (ws !== "labs") return [];
  const now = minutesOf(NOW) ?? 0;
  return TODAY.flatMap((entry) => {
    const block = blocks.find((candidate) => candidate.name === entry.where);
    if (!block) return [];
    return [
      {
        time: entry.time,
        title: entry.title,
        where: entry.where,
        record: entry.record,
        block,
        upcoming: (minutesOf(entry.time) ?? 0) > now,
      },
    ];
  });
}

/** "in 34 min", "in 4 h". */
export function untilLabel(time: string): string {
  const minutes = (minutesOf(time) ?? 0) - (minutesOf(NOW) ?? 0);
  if (minutes < 60) return `in ${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `in ${String(hours)} h` : `in ${String(hours)} h ${String(rest)} min`;
}

/** The one line of orientation at the top of Home: the day, the workspace, what is waiting. */
export function Lead({ className }: { className?: string }) {
  const { workspace } = useWorkspace();
  const { needsYou } = useInbox();
  const next = useAgenda().find((entry) => entry.upcoming);
  return (
    <header className={cn("flex flex-col gap-1.5", className)}>
      <h2 className="text-xl font-semibold tracking-tight">{DATE}</h2>
      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
        <WorkspaceAvatar workspace={workspace} size="xs" />
        <span className="font-medium text-foreground">{workspace.name}.</span>
        {needsYou.length > 0 ? (
          <button
            type="button"
            onClick={() => go("inbox")}
            className="rounded-sm underline-offset-3 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
          >
            {needsYou.length === 1
              ? "1 thing needs you."
              : `${String(needsYou.length)} things need you.`}
          </button>
        ) : (
          <span>Nothing needs you.</span>
        )}
        {next && (
          <span>
            Next is {next.title} at <span className="tabular-nums">{next.time}</span>.
          </span>
        )}
      </p>
    </header>
  );
}

export function SectionHead({
  title,
  count,
  action,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-7 items-center gap-2 border-b pb-2">
      <h3 className="text-[13px] font-semibold">{title}</h3>
      {count !== undefined && (
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      )}
      {action && <div className="ml-auto">{action}</div>}
    </div>
  );
}

export function TextLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm text-xs text-muted-foreground underline-offset-3 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
    >
      {children}
    </button>
  );
}

/** A full-width row that opens something. Rows share the section's left edge. */
export function RowButton({
  onClick,
  className,
  children,
}: {
  onClick: (() => void) | undefined;
  className?: string;
  children: ReactNode;
}) {
  const base = cn(
    "-mx-2 flex w-[calc(100%+1rem)] items-start gap-3 rounded-lg px-2 py-2 text-left",
    className,
  );
  if (!onClick) return <div className={base}>{children}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        base,
        "outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring",
      )}
    >
      {children}
    </button>
  );
}
