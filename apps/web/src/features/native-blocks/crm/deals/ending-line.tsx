import { CircleCheck, CircleX, Pause, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { Dot } from "@/features/records/value";
import { sayAmount, shareOf, totalOf } from "@/lib/amounts";
import { dayIn, dayInside, daysBetween, wholeDay } from "@/lib/days";
import { cn } from "@/lib/utils";
import type { Option } from "@/sync/records/types";
import { inDays, isPaused, type Standing } from "./days";

type Of = {
  deal: Standing;
  /** The stage that it is in, as the team calls it now. */
  stage: Option;
  /** Which day it is in the workspace, and its time zone. */
  today: string;
  zone: string;
  /** What can be done about it, at the end of the line. Missing for whoever only looks. */
  children?: ReactNode;
};
const line = "flex min-h-7 flex-wrap items-center gap-x-(--space-3) gap-y-1 text-text-2";
/** Why it was lost, within a sentence. */
const because = (why: string | undefined) => why?.toLowerCase() ?? "no reason";

/** "Won 11 Dec after 55 days" */
export function Won({ deal, stage, today, zone, children }: Of) {
  const { closed, created_at: added } = deal;
  // Somebody can say that it closed before they added it here.
  const long = closed && added ? daysBetween(dayIn(new Date(added), zone), closed) : 0;
  return (
    <div className={line}>
      <span className="flex min-w-0 items-center gap-1.5">
        <CircleCheck aria-hidden className="size-4 shrink-0 text-mark-green" />
        <span title={closed ? wholeDay(closed) : undefined}>
          <Name {...{ stage }} />
          {closed && ` ${dayInside(closed, today)}`}
          {long > 0 && ` after ${inDays(long)}`}
        </span>
      </span>
      {children}
    </div>
  );
}

/** "Lost 9 Nov: price", when to try again, and what somebody noted. */
export function Lost({ deal, stage, today, why, children }: Of & { why: string | undefined }) {
  const { closed, try_again_on: again, lost_note: note } = deal;
  return (
    <div className="flex flex-col gap-1">
      <div className={line}>
        <span className="flex min-w-0 items-center gap-1.5">
          <CircleX aria-hidden className="size-4 shrink-0 text-mark-red" />
          <span title={closed ? wholeDay(closed) : undefined}>
            <Name {...{ stage }} />
            {closed && ` ${dayInside(closed, today)}`}: {because(why)}
          </span>
        </span>
        {again && <span title={wholeDay(again)}>Try again {dayInside(again, today)}</span>}
        {children}
      </div>
      {note && <Note>{note}</Note>}
    </div>
  );
}
const Note = ({ children }: { children: ReactNode }) => (
  <p className="max-w-prose text-pretty wrap-anywhere whitespace-pre-line text-foreground">
    {children}
  </p>
);
const Name = ({ stage }: Pick<Of, "stage">) => (
  <span className="font-medium text-foreground">{stage.name}</span>
);

/** What matters while it is open: the chance and what is expected, or until when it rests. */
export function Open({
  deal,
  stage,
  today,
  days,
  isLong,
  why,
  children,
  resume,
}: Of & {
  days: number | undefined;
  isLong: boolean;
  /** Why it was lost before somebody opened it again. */
  why: string | undefined;
  /** What stands in place of the rest while it is paused. */
  resume: ReactNode;
}) {
  const { paused_until: until, value, lost_before: before, lost_before_note: note } = deal;
  const { chance, most_days: most = 0 } = stage.numbers ?? {};
  const total = value ? totalOf(value) : "0";
  const amber = "text-(--yellow) tabular-nums";
  return (
    <div className="flex flex-col">
      {until && isPaused(deal, today) ? (
        <div className={line}>
          <span className="flex items-center gap-1.5" title={wholeDay(until)}>
            <Pause aria-hidden className="size-3.5 text-icon" />
            Paused until {dayInside(until, today)}
          </span>
          {resume}
          {children}
        </div>
      ) : (
        <div
          className={cn(
            line,
            // In a wide place the bar has the name and the days, and the buttons stand beside it.
            chance === undefined && !isLong && (children ? "@2xl:hidden" : "@[26rem]:hidden"),
          )}
        >
          <span className="flex min-w-0 items-center gap-1.5 @[26rem]:hidden">
            <Dot option={stage} />
            <span className="min-w-0 truncate font-medium text-foreground">{stage.name}</span>
            {days !== undefined && (
              <span className={cn("shrink-0", isLong ? amber : "tabular-nums")}>
                {days ? inDays(days) : "since today"}
              </span>
            )}
          </span>
          {chance !== undefined && (
            <span className="tabular-nums @max-[26rem]:hidden">
              {String(chance)}% chance
              {Number(total) > 0 &&
                `, ${sayAmount(shareOf(total, chance), value?.currency)} expected`}
            </span>
          )}
          {isLong && (
            <span className={cn(amber, "@max-[26rem]:hidden")}>
              {inDays((days ?? 0) - most)} over the target
            </span>
          )}
          {children}
        </div>
      )}
      {before && (
        <p className="flex items-start gap-1.5 text-text-2">
          <RotateCcw aria-hidden className="mt-[3px] size-3.5 shrink-0 text-icon" />
          <span className="min-w-0 text-pretty wrap-anywhere" title={wholeDay(before)}>
            Lost before, {dayInside(before, today)}: {because(why)}
            {note && `. ${note}`}
          </span>
        </p>
      )}
    </div>
  );
}
