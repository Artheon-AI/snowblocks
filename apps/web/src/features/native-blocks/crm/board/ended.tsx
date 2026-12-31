import { useSource } from "@/features/records/source";
import { dayInside, dayLabel } from "@/lib/days";
import { useToday } from "@/lib/today";
import type { Option } from "@/sync/records/types";
import { useColumn } from "@/sync/records/use-records";
import type { Deal } from "@/features/native-blocks/crm/deals";
import { nameIn } from "./words";

/** On the card of a deal that ended: when that was, or why it was lost. */
export function Ended({ deal, stage }: { deal: Deal; stage: Option }) {
  const { records, zone } = useSource();
  const why = useColumn(records, { kind: deal.kind, column: "lost_because" });
  const { closed, try_again_on: again } = deal;
  const today = useToday(zone);
  const isLost = stage.means === "lost";
  const says = isLost
    ? (nameIn(why, deal) ?? "No reason")
    : `${stage.name} ${closed ? dayInside(closed, today) : ""}`;
  return (
    <p className="flex min-h-5 items-baseline gap-2 text-text-2">
      <span className="min-w-0 flex-1 truncate" title={says}>
        {says}
      </span>
      {isLost && (
        <span className="shrink-0 text-xs text-text-3">
          {again ? `Again ${dayInside(again, today)}` : closed && dayLabel(closed, today)}
        </span>
      )}
    </p>
  );
}
