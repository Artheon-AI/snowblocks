import { isOffered } from "@/sync/records/columns";
import { CircleCheck, CircleX, RotateCcw } from "lucide-react";
import { useLayoutEffect, useRef } from "react";

import { Button } from "@/components/ui/button";
import { needsYou, Notice } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { daysSince } from "@/lib/days";
import { goOnHere, useHeir } from "@/lib/focus";
import { useToday } from "@/lib/today";
import { cn } from "@/lib/utils";
import type { Option } from "@/sync/records/types";
import { useAside, useCell, useColumn, useOf, useSeen } from "@/sync/records/use-records";
import { nameIn } from "@/features/native-blocks/crm/board/words";
import { daysOf, hasEnded, partsOf, type Standing } from "./days";
import { Lost, Open, Won } from "./ending-line";
import { StageBar } from "./stage-bar";
import { useEnding, useRest } from "./use-ending";

/** Where a deal stands: its stages in a row, and below them what matters now. */
export function DealHead({
  id,
  isBeside,
}: {
  id: string;
  /** The details are on screen too, and have the question about a stage that was not saved. */
  isBeside: boolean;
}) {
  const { records, canEdit, zone } = useSource();
  const ending = useEnding();
  const rest = useRest();
  const at = { kind: "deal", id, column: "stage" };
  const column = useColumn(records, at);
  const lostBecause = useColumn(records, { ...at, column: "lost_because" });
  const before = useColumn(records, { ...at, column: "lost_before_because" });
  const cell = useCell(records, at);
  const late = useAside(records, { ...at, column: "days_in_stage" }, zone);
  const seen = useSeen(records, id) as Standing | undefined;
  const isBarred = useOf(records, id, () => !!records.barred(at));
  const today = useToday(zone);
  const box = useRef<HTMLDivElement>(null);
  /** What had the keyboard in here. A deal that ends or goes on has other buttons. */
  const last = useRef<Element>(null);
  function toFirst() {
    const all = box.current?.querySelectorAll<HTMLElement>(
      "[data-goes-on], [role=radio][aria-checked=true]",
    );
    const shown = [...(all ?? [])].filter((one) => one.offsetParent);
    goOnHere(shown.find((one) => one.matches("[data-goes-on]")) ?? shown[0] ?? null);
  }
  const goOn = () => {
    if (last.current?.isConnected === false) toFirst();
  };
  useLayoutEffect(goOn);
  useHeir(goOn);
  const saved = records.get(id) as Standing | undefined;
  if (!saved || !seen || column?.is.type !== "choice") return null;
  const { options } = column.is;
  const stage = options.find((one) => one.id === seen.stage);
  if (!stage) return null;
  const spent = daysOf(saved, seen, (moment) => daysSince(moment, zone));
  const isOpen = !hasEnded(stage);
  // They just moved it, so what is late is about the stage before.
  const isLong = isOpen && saved.stage === seen.stage && late?.is === "long";
  const can = canEdit && !isBarred ? ending : undefined;
  const go = (to: Option) => void can?.move([id], to.id);
  const ends = can && isOpen ? options.filter((one) => hasEnded(one) && isOffered(one)) : [];
  const reopen = can && (
    <Button
      variant="outline"
      size="sm"
      className={strong}
      data-goes-on=""
      onClick={() => can.reopen(id)}
    >
      <RotateCcw aria-hidden /> Reopen
    </Button>
  );
  const of = { deal: seen, stage, today, zone };
  return (
    <div
      ref={box}
      className="flex min-w-0 flex-col gap-(--space-2)"
      onFocus={({ target }) => void (last.current = target)}
    >
      <div className="flex items-start gap-(--space-2)">
        <div className="min-w-0 flex-1">
          <StageBar
            {...{ isOpen, isLong, isWon: stage.means === "won" }}
            parts={partsOf(options, seen, spent)}
            go={can && go}
          />
        </div>
        <Ends
          {...{ ends, go }}
          className="shrink-0 gap-(--space-1-5) @max-2xl:hidden"
          each="h-12.5 px-(--space-3)"
        />
      </div>
      {!isBeside && needsYou(cell) && (
        <div className="rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
          <Notice {...{ at, cell, column }} done={toFirst} />
        </div>
      )}
      {stage.means === "won" ? (
        <Won {...of}>{reopen && <span className={atEnd}>{reopen}</span>}</Won>
      ) : stage.means === "lost" ? (
        <Lost {...of} why={nameIn(lostBecause, seen)}>
          {reopen && (
            <span className={atEnd}>
              <Button
                variant="ghost"
                size="sm"
                className="font-normal text-foreground max-sm:h-11"
                onClick={() => can.askWhy(id)}
              >
                Change
              </Button>
              {reopen}
            </span>
          )}
        </Lost>
      ) : (
        <Open
          {...of}
          {...{ isLong }}
          days={spent.now}
          why={nameIn(before, seen)}
          resume={
            can && (
              <Button
                variant="outline"
                size="sm"
                className={strong}
                onClick={() => void rest(id, "")}
              >
                Resume
              </Button>
            )
          }
        >
          <Ends {...{ ends, go }} className="ml-auto gap-1.5 @2xl:hidden" each="max-sm:h-11" />
        </Open>
      )}
    </div>
  );
}
const atEnd = "ml-auto flex gap-1.5";
/** The words beside it are lighter. */
const strong = "text-foreground max-sm:h-11";

/** Won and Lost, while it is open. */
function Ends({
  ends,
  go,
  className,
  each,
}: {
  ends: Option[];
  go: (to: Option) => void;
  className: string;
  each: string;
}) {
  if (!ends.length) return null;
  return (
    <span className={cn("flex", className)}>
      {ends.map((end) => (
        <Button
          key={end.id}
          variant="outline"
          size="sm"
          className={cn("text-foreground", each)}
          onClick={() => go(end)}
        >
          {end.means === "won" ? (
            <CircleCheck aria-hidden className="text-mark-green" />
          ) : (
            <CircleX aria-hidden className="text-mark-red" />
          )}
          {end.name}
        </Button>
      ))}
    </span>
  );
}
