import { useRef } from "react";

import { useSay } from "@/features/records/messages";
import { needsYou, Notice } from "@/features/records/notice";
import { useSource } from "@/features/records/source";
import { daysSince } from "@/lib/days";
import { useToday } from "@/lib/today";
import type { Option } from "@/sync/records/types";
import { useAside, useCell, useColumn, useOf, useSeen } from "@/sync/records/use-records";
import { nameIn } from "@/features/native-blocks/crm/board/words";
import { daysOf, hasEnded, partsOf, type Standing } from "./days";
import { Lost, Open, Won } from "./ending-line";
import { StageBar } from "./stage-bar";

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
  const say = useSay();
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
  const saved = records.get(id) as Standing | undefined;
  if (!saved || !seen || column?.is.type !== "choice") return null;
  const { options } = column.is;
  const stage = options.find((one) => one.id === seen.stage);
  if (!stage) return null;
  const spent = daysOf(saved, seen, (moment) => daysSince(moment, zone));
  const isOpen = !hasEnded(stage);
  // They just moved it, so what is late is about the stage before.
  const isLong = isOpen && saved.stage === seen.stage && late?.is === "long";
  const name = records.called(id) ?? "";
  async function go(to: Option) {
    records.set(at, to.id);
    await records.settled(id);
    // Somebody else can have moved it first, and then it is not there.
    if (records.cell(at).state) return;
    say(isOpen ? `${name} moved to ${to.name}` : `${name} is open again`, { isChange: true });
  }
  const of = { deal: seen, stage, today, zone };
  return (
    <div ref={box} className="flex min-w-0 flex-col gap-(--space-2)">
      <StageBar
        {...{ isOpen, isLong, isWon: stage.means === "won" }}
        parts={partsOf(options, seen, spent)}
        go={canEdit && !isBarred ? (to) => void go(to) : undefined}
      />
      {!isBeside && needsYou(cell) && (
        <div className="rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)">
          <Notice
            {...{ at, cell, column }}
            done={() => {
              const bars = box.current!.querySelectorAll<HTMLElement>("[role=radio][tabindex='0']");
              [...bars].find((bar) => bar.offsetParent)?.focus({ preventScroll: true });
            }}
          />
        </div>
      )}
      {stage.means === "won" ? (
        <Won {...of} />
      ) : stage.means === "lost" ? (
        <Lost {...of} why={nameIn(lostBecause, seen)} />
      ) : (
        <Open {...of} {...{ isLong }} days={spent.now} why={nameIn(before, seen)} />
      )}
    </div>
  );
}
