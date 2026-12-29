// PROTOTYPE ONLY. Where a deal stands: its stages in a row, each a press away and with the days it
// spent there, then how it ends. Under them stands what matters now: the chance, why it was lost,
// or until when it rests.
import { CircleCheck, CircleX, Pause, RotateCcw } from "lucide-react";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { moveDeals, openWindow, told } from "../actions";
import { dayLabel, daysSince, fullDate } from "../dates";
import { daysInStage, isPaused, lostIn, stageDays } from "../derive";
import { Dot } from "../marks";
import { pauseDeal, stageOf, type Data, type Rec, type Stage } from "../model";
import { currencyIn, euro, total } from "../schema";
import { StartProject } from "../won";

const days = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
const inside = (day: string) =>
  /^(Today|Yesterday|Tomorrow)$/.test(day) ? day.toLowerCase() : day;

export function Stages({ data, rec }: { data: Data; rec: Rec }) {
  const { stages } = data.config.all;
  const now = stageOf(data, rec.values.stage);
  const open = stages.filter((stage) => !stage.end);
  const from = now?.end === "lost" ? lostIn(data, rec.ref) : undefined;
  const at = now?.end
    ? now.end === "won"
      ? open.length
      : open.findIndex((stage) => stage.id === from)
    : open.findIndex((stage) => stage.id === now?.id);
  const spent = stageDays(data, rec);
  const here = daysInStage(rec);
  const slow = !now?.end && here > (now?.target ?? Infinity);
  const go = (stage: Stage) => moveDeals([rec.ref], stage.id);

  return (
    <div className="flex flex-col gap-(--space-2)">
      <div className="flex gap-(--space-2) @max-[26rem]:hidden">
        <div
          data-fixed
          role="radiogroup"
          aria-label="Stage"
          className="flex min-w-0 flex-1 rounded-lg border border-hair-2 bg-card shadow-(--sh-card)"
        >
          {open.map((stage, index) => {
            const on = stage.id === now?.id;
            const been = index < at || (now?.end === "lost" && index === at);
            const count = spent.get(stage.id);
            const note =
              on || (been && count !== undefined)
                ? days(count ?? 0)
                : now?.end
                  ? "–"
                  : `${String(stage.chance ?? 0)}%`;
            return (
              <button
                key={stage.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={`${stage.name}, ${on || been ? note : now?.end ? "skipped" : `chance ${note}`}`}
                title={
                  stage.target !== undefined && (on || been)
                    ? `${days(count ?? 0)}, at most ${String(stage.target)} is the target`
                    : `Chance ${String(stage.chance ?? 0)}%`
                }
                onClick={() => go(stage)}
                className={cn(
                  "relative flex h-12 min-w-0 flex-1 flex-col justify-center overflow-hidden border-r border-hair px-(--space-2-5) text-left outline-none @2xl:px-(--space-3) first:rounded-l-lg last:rounded-r-lg last:border-r-0 hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset",
                  on && "bg-(--wash-on) hover:bg-(--wash-on)",
                )}
              >
                <span
                  className={cn(
                    "truncate",
                    on ? "font-semibold" : been ? "text-foreground" : "text-text-2",
                  )}
                >
                  {stage.name}
                </span>
                <span
                  className={cn(
                    "truncate text-xs tabular-nums",
                    on && slow ? "text-(--yellow)" : on ? "text-text-2" : "text-text-3",
                  )}
                >
                  {note}
                </span>
                {(on || been) && (
                  <span
                    aria-hidden
                    className={cn(
                      "absolute inset-x-0 bottom-0 h-0.5",
                      now?.end === "lost" && index === at
                        ? "bg-mark-red"
                        : now?.end === "won"
                          ? "bg-mark-green"
                          : on
                            ? "bg-foreground"
                            : "bg-foreground/35",
                    )}
                  />
                )}
              </button>
            );
          })}
        </div>
        {!now?.end && (
          <div className="flex shrink-0 gap-(--space-1-5) @max-2xl:hidden">
            <Ends stages={stages} go={go} className="h-12.5 px-(--space-3)" />
          </div>
        )}
      </div>
      <div data-fixed role="radiogroup" aria-label="Stage" className="flex gap-1 @[26rem]:hidden">
        {open.map((stage, index) => (
          <button
            key={stage.id}
            type="button"
            role="radio"
            aria-checked={stage.id === now?.id}
            aria-label={stage.name}
            title={stage.name}
            onClick={() => go(stage)}
            className="group/stage flex h-(--ctl-xs) flex-1 items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring max-sm:h-11"
          >
            <span
              className={cn(
                "h-1.5 w-full rounded-full bg-(--wash-press) group-hover/stage:bg-text-3",
                index <= at &&
                  (now?.end === "won"
                    ? "bg-mark-green"
                    : now?.end === "lost" && index === at
                      ? "bg-mark-red"
                      : "bg-foreground/70"),
              )}
            />
          </button>
        ))}
      </div>
      <Now data={data} rec={rec} now={now} slow={slow} from={from}>
        {!now?.end && (
          <span className="ml-auto flex gap-1.5 @2xl:hidden">
            <Ends stages={stages} go={go} />
          </span>
        )}
      </Now>
    </div>
  );
}

const Ends = ({
  stages,
  go,
  className,
}: {
  stages: Stage[];
  go: (stage: Stage) => void;
  className?: string;
}) =>
  stages
    .filter((stage) => stage.end)
    .map((stage) => (
      <Button
        data-changes
        key={stage.id}
        variant="outline"
        size="sm"
        className={className}
        onClick={() => go(stage)}
      >
        {stage.end === "won" ? (
          <CircleCheck data-icon="inline-start" className="text-mark-green" />
        ) : (
          <CircleX data-icon="inline-start" className="text-mark-red" />
        )}
        {stage.name}
      </Button>
    ));

function Now({
  data,
  rec,
  now,
  slow,
  from,
  children,
}: {
  data: Data;
  rec: Rec;
  now: Stage | undefined;
  slow: boolean;
  /** The stage it was lost in. */
  from: string | undefined;
  children: ReactNode;
}) {
  const { stages, lostReasons } = data.config.all;
  const { closed, lostNote, tryAgain, pausedUntil } = rec.values;
  const why = (id: unknown) => lostReasons.find((entry) => entry.id === id)?.name;
  const line = "flex min-h-7 flex-wrap items-center gap-x-(--space-3) gap-y-1 text-text-2";
  const reopen = (
    <Button
      data-changes
      variant="outline"
      size="sm"
      onClick={() => moveDeals([rec.ref], from ?? stages.findLast((stage) => !stage.end)?.id ?? "")}
    >
      <RotateCcw data-icon="inline-start" />
      Reopen
    </Button>
  );
  const day = typeof closed === "string" ? closed : undefined;
  if (now?.end === "won")
    return (
      <div className={line}>
        <span className="flex items-center gap-1.5">
          <CircleCheck className="size-4 text-mark-green" aria-hidden />
          <span>
            <span className="font-medium text-foreground">{now.name}</span>
            {day && ` ${inside(dayLabel(day))}`}
            {day &&
              daysSince(rec.created) > daysSince(day) &&
              ` after ${days(daysSince(rec.created) - daysSince(day))}`}
          </span>
        </span>
        <span className="ml-auto flex gap-1.5">
          <StartProject deal={rec.ref} />
          {reopen}
        </span>
      </div>
    );
  if (now?.end === "lost")
    return (
      <div className="flex flex-col gap-1">
        <div className={line}>
          <span className="flex min-w-0 items-center gap-1.5">
            <CircleX className="size-4 shrink-0 text-mark-red" aria-hidden />
            <span>
              <span className="font-medium text-foreground">{now.name}</span>
              {day && ` ${inside(dayLabel(day))}`}:{" "}
              {(why(rec.values.lostReason) ?? "no reason").toLowerCase()}
            </span>
          </span>
          {typeof tryAgain === "string" && (
            <span title={fullDate(tryAgain)}>Try again {inside(dayLabel(tryAgain))}</span>
          )}
          <span className="ml-auto flex gap-1.5">
            <Button
              data-changes
              variant="ghost"
              size="sm"
              className="font-normal"
              onClick={() => openWindow("lost", { refs: [rec.ref] })}
            >
              Change
            </Button>
            {reopen}
          </span>
        </div>
        {typeof lostNote === "string" && lostNote && (
          <p className="max-w-prose text-pretty whitespace-pre-line">{lostNote}</p>
        )}
      </div>
    );
  const before = rec.lostBefore;
  return (
    <div className="flex flex-col">
      <div className={line}>
        {isPaused(rec) ? (
          <>
            <span className="flex items-center gap-1.5">
              <Pause className="size-3.5 text-icon" aria-hidden />
              Paused until {inside(dayLabel(String(pausedUntil)))}
            </span>
            <Button
              data-changes
              variant="outline"
              size="sm"
              onClick={() => told(`${rec.name} is no longer paused`, pauseDeal(rec.ref, null))}
            >
              Resume
            </Button>
          </>
        ) : (
          <>
            <span className="flex items-center gap-1.5 @[26rem]:hidden">
              <Dot tone={now?.tone} />
              <span className="font-medium text-foreground">{now?.name}</span>
              <span className={cn("tabular-nums", slow && "text-(--yellow)")}>
                {daysInStage(rec) === 0 ? "since today" : days(daysInStage(rec))}
              </span>
            </span>
            <span className="tabular-nums @max-[26rem]:hidden">
              {now?.chance ?? 0}% chance
              {total(rec.values.value) > 0 &&
                `, ${euro((total(rec.values.value) * (now?.chance ?? 0)) / 100, currencyIn(rec.values.value))} expected`}
            </span>
            {slow && (
              <span className="text-(--yellow) tabular-nums @max-[26rem]:hidden">
                {days(daysInStage(rec) - (now?.target ?? 0))} over the target
              </span>
            )}
          </>
        )}
        {children}
      </div>
      {before && (
        <p className="flex items-start gap-1.5 text-text-2">
          <RotateCcw className="mt-[3px] size-3.5 shrink-0 text-icon" aria-hidden />
          <span className="min-w-0 text-pretty">
            Lost before, {inside(dayLabel(before.on))}:{" "}
            {(why(before.reason) ?? "no reason").toLowerCase()}
            {before.note && `. ${before.note}`}
          </span>
        </p>
      )}
    </div>
  );
}
