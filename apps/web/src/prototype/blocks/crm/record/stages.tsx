// PROTOTYPE ONLY. Where a deal stands: its stages in a row, each a press away.
import { Check, Pause } from "lucide-react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { moveDeals, told } from "../actions";
import { dayLabel } from "../dates";
import { daysInStage } from "../derive";
import { Dot } from "../marks";
import { pauseDeal, stageOf, type Data, type Rec } from "../model";

export function Stages({ data, rec }: { data: Data; rec: Rec }) {
  const { stages, lostReasons } = data.config.all;
  const now = stageOf(data, rec.values.stage);
  const at = stages.findIndex((stage) => stage.id === now?.id);
  const days = daysInStage(rec);
  const paused = typeof rec.values.pausedUntil === "string" ? rec.values.pausedUntil : undefined;
  const reason = lostReasons.find((entry) => entry.id === rec.values.lostReason)?.name;
  return (
    <div className="flex flex-col gap-(--space-2)">
      <div
        role="radiogroup"
        aria-label="Stage"
        className="flex @max-lg:hidden rounded-lg border border-hair-2 bg-card shadow-(--sh-card)"
      >
        {stages.map((stage, index) => {
          const on = index === at;
          const past = !now?.end && index < at;
          return (
            <button
              key={stage.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => moveDeals([rec.ref], stage.id)}
              className={cn(
                "flex h-(--ctl) min-w-0 flex-1 shrink-0 items-center justify-center gap-1.5 border-r border-hair px-2.5 whitespace-nowrap text-text-2 outline-none first:rounded-l-lg last:rounded-r-lg last:border-r-0 hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                on && "bg-(--wash-press) font-medium text-foreground hover:bg-(--wash-press)",
              )}
            >
              {past ? (
                <Check className="size-3 text-mark-green" strokeWidth={2.5} aria-hidden />
              ) : (
                on && <Dot tone={stage.tone} />
              )}
              {stage.name}
            </button>
          );
        })}
      </div>
      <div role="radiogroup" aria-label="Stage" className="flex gap-1 @lg:hidden">
        {stages
          .filter((stage) => !stage.end)
          .map((stage, index) => (
            <button
              key={stage.id}
              type="button"
              role="radio"
              aria-checked={index === at}
              aria-label={stage.name}
              title={stage.name}
              onClick={() => moveDeals([rec.ref], stage.id)}
              className="group/stage flex h-6 flex-1 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span
                className={cn(
                  "h-1.5 w-full rounded-full bg-(--wash-press) group-hover/stage:bg-text-3",
                  (index <= at || now?.end === "won") && !(now?.end === "lost") && "bg-foreground/70",
                )}
              />
            </button>
          ))}
      </div>
      <p className="flex min-h-6 flex-wrap items-center gap-x-3 text-text-2">
        {paused ? (
          <>
            <span className="flex items-center gap-1.5">
              <Pause className="size-3.5 text-icon" aria-hidden />
              Paused until {dayLabel(paused)}
            </span>
            <Button
              variant="ghost"
              size="xs"
              onClick={() => told(`${rec.name} goes on`, pauseDeal(rec.ref, null))}
            >
              Go on now
            </Button>
          </>
        ) : now?.end === "lost" ? (
          <span>
            {reason ? `Lost because of: ${reason.toLowerCase()}` : "Lost"}
            {typeof rec.values.tryAgain === "string" &&
              `. Try again ${dayLabel(rec.values.tryAgain)}`}
          </span>
        ) : now?.end === "won" ? (
          <span>
            Won{" "}
            {typeof rec.values.closed === "string" ? dayLabel(rec.values.closed).toLowerCase() : ""}
          </span>
        ) : (
          <>
            <span
              className={cn(now?.target !== undefined && days > now.target && "text-(--yellow)")}
            >
              {days === 0
                ? "Moved here today"
                : `${String(days)} ${days === 1 ? "day" : "days"} in ${now?.name ?? "this stage"}`}
            </span>
            <span className="tabular-nums">{now?.chance}% chance</span>
            <span className="ml-auto flex gap-1.5 @lg:hidden">
              {stages
                .filter((stage) => stage.end)
                .map((stage) => (
                  <Button
                    key={stage.id}
                    variant="outline"
                    size="xs"
                    onClick={() => moveDeals([rec.ref], stage.id)}
                  >
                    <Dot tone={stage.tone} />
                    {stage.name}
                  </Button>
                ))}
            </span>
          </>
        )}
      </p>
    </div>
  );
}
