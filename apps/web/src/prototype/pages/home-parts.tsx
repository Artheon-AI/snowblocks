// PROTOTYPE ONLY. Pieces shared by the five Home variations. The day is static: it is always
// this Wednesday morning in the synthetic data.
import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import {
  go,
  openBlock,
  openOverlay,
  openRecord,
  openSettings,
  useBlocks,
  useInbox,
  useWorkspace,
} from "../nav";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { MEETINGS, TODAY_INDEX, type Jump, type Meeting } from "./home-data";
import { isOpen, KIND, sourceName } from "./inbox-data";

export const NOW = "10:26";
export const DATE = "Wednesday 16 December";

/** Follow any Home link. */
export function jump(target: Jump): void {
  if (target.to === "place") {
    go(target.at, target.peek ? { peek: target.peek } : {});
  } else if (target.to === "record") {
    openRecord(target.ref);
  } else if (target.to === "settings") {
    openSettings(target.path);
  } else {
    go("inbox");
  }
}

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

/** "in 34 min", "in 4 h". */
export function untilLabel(time: string): string {
  const minutes = (minutesOf(time) ?? 0) - (minutesOf(NOW) ?? 0);
  if (minutes <= 0) return "now";
  if (minutes < 60) return `in ${String(minutes)} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest === 0 ? `in ${String(hours)} h` : `in ${String(hours)} h ${String(rest)} min`;
}

/** The next upcoming meeting today, when Booking is installed. */
export function useNextMeeting(): Meeting | undefined {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  if (!blocks.some((block) => block.id === "booking")) return undefined;
  const now = minutesOf(NOW) ?? 0;
  return (MEETINGS[ws] ?? []).find(
    (meeting) => meeting.day === TODAY_INDEX && (minutesOf(meeting.start) ?? 0) > now,
  );
}

/** Scrollable Home body for the wider views: numbers, activity and the empty workspace. */
export function HomeCanvas({
  maxWidth = "max-w-[74rem]",
  className,
  children,
}: {
  maxWidth?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-7 px-5 pt-6 @2xl:px-8 @2xl:pt-8",
          maxWidth,
          className,
        )}
        // Room to scroll the last row clear of the account card in the corner.
        style={{ paddingBottom: "calc(var(--corner, 0px) + 2rem)" }}
      >
        {children}
      </div>
    </div>
  );
}

/** One line of orientation at the top of Home: the day, the workspace, what is waiting. */
export function Lead({
  action,
  note,
  className,
}: {
  action?: ReactNode;
  note?: ReactNode;
  className?: string;
}) {
  const { workspace } = useWorkspace();
  const { needsYou } = useInbox();
  const next = useNextMeeting();
  return (
    <header
      className={cn(
        "flex flex-col gap-3 @xl:flex-row @xl:items-end @xl:justify-between",
        className,
      )}
    >
      <div className="flex min-w-0 flex-col gap-1.5">
        <h2 className="text-xl font-semibold tracking-tight">{DATE}</h2>
        <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
          <WorkspaceAvatar workspace={workspace} size="xs" />
          <span className="font-medium text-foreground">{workspace.name}.</span>
          {needsYou.length > 0 ? (
            <button
              type="button"
              onClick={() => go("inbox")}
              className="rounded-sm font-medium text-foreground underline-offset-3 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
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
              Next is {next.title} at <span className="tabular-nums">{next.start}</span>.
            </span>
          )}
          {note}
        </p>
      </div>
      {action && <div className="flex shrink-0 items-center gap-2">{action}</div>}
    </header>
  );
}

export function SectionHead({
  title,
  count,
  action,
  className,
}: {
  title: string;
  count?: number;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex min-h-7 items-center gap-2 border-b pb-2", className)}>
      <h3 className="text-[13px] font-semibold tracking-tight">{title}</h3>
      {count !== undefined && (
        <span className="text-xs text-muted-foreground tabular-nums">{count}</span>
      )}
      {action && <div className="ml-auto flex items-center gap-2">{action}</div>}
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

/** Compact "Needs you" strip reused by Today and Recents so urgent items stay visible. */
export function NeedsYouStrip({ limit = 3 }: { limit?: number }) {
  const blocks = useBlocks();
  const { needsYou } = useInbox();
  if (needsYou.length === 0) return null;
  const shown = needsYou.slice(0, limit);
  const more = needsYou.length - shown.length;
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead
        title="Needs you"
        count={needsYou.length}
        action={
          <TextLink onClick={() => go("inbox")}>
            {more > 0 ? `${String(more)} more in Inbox` : "Open Inbox"}
          </TextLink>
        }
      />
      <ul className="flex flex-col">
        {shown.map((item) => {
          const Icon = KIND[item.kind].icon;
          return (
            <li key={item.id}>
              <RowButton onClick={() => go(`inbox/${item.id}`)}>
                <Icon
                  aria-label={KIND[item.kind].label}
                  className={cn(
                    "mt-0.5 size-4 shrink-0",
                    isOpen(item) && item.severity === "critical"
                      ? "text-destructive"
                      : "text-warning",
                  )}
                />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{item.title}</span>
                  <span className="truncate text-xs text-muted-foreground">{item.summary}</span>
                </span>
                <span className="flex shrink-0 flex-col items-end gap-0.5 text-xs text-muted-foreground">
                  <time className="tabular-nums">{item.when}</time>
                  <span>{sourceName(blocks, item.block)}</span>
                </span>
              </RowButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export const CONNECTION_STATUS: Record<string, { label: string; dot: string }> = {
  connected: { label: "Connected", dot: "bg-success" },
  expired: { label: "Connection expired", dot: "bg-warning" },
  "not-connected": { label: "Not connected", dot: "bg-muted-foreground/40" },
};

/**
 * Fallback shown when a view has no native data to display (for example an external-only
 * workspace or a quiet scratch workspace). Explains why and keeps every installed block one
 * click away.
 */
export function QuietWorkspaceFallback({ blocks, reason }: { blocks: Block[]; reason: string }) {
  const onlyApps = blocks.length > 0 && blocks.every((block) => block.kind === "external");
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col items-start justify-between gap-3 rounded-xl border bg-muted/30 px-4 py-3.5 @xl:flex-row @xl:items-center">
        <p className="max-w-prose text-[13px] leading-relaxed text-muted-foreground">{reason}</p>
        <Button
          variant="outline"
          size="sm"
          className="shrink-0"
          onClick={() => openOverlay("catalogue")}
        >
          Add a block
        </Button>
      </div>
      <BlockDirectory blocks={blocks} title={onlyApps ? "Your apps" : "Your blocks"} />
    </div>
  );
}

/** Clean list of installed blocks/apps with connection state or open action. */
export function BlockDirectory({ blocks, title }: { blocks: Block[]; title: string }) {
  if (blocks.length === 0) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <SectionHead title={title} count={blocks.length} />
      <ul className="grid grid-cols-1 gap-x-6 @2xl:grid-cols-2">
        {blocks.map((block) => {
          const status = block.external ? CONNECTION_STATUS[block.external.status] : undefined;
          return (
            <li key={block.id}>
              <RowButton onClick={() => openBlock(block)} className="items-center">
                <BlockIcon block={block} variant="tile" size="sm" />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                  <span className="truncate text-[13px] font-medium">{block.name}</span>
                  <span className="truncate text-xs text-muted-foreground">
                    {block.external ? block.external.host : block.about}
                  </span>
                </span>
                {block.external ? (
                  <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
                    <span className="flex items-center gap-1.5">
                      <span aria-hidden className={cn("size-1.5 rounded-full", status?.dot)} />
                      <span className="hidden @md:inline">{status?.label}</span>
                    </span>
                    <OpensOutside />
                  </span>
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                )}
              </RowButton>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
