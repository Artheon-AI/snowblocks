import { Dot } from "@/features/records/value";
import { cn } from "@/lib/utils";
import { counted, isWorth, shortSum, withoutRate, type Lane } from "./words";

/** While somebody holds a card: that it can come here, and that it would. */
const heldLook = ({ option }: Lane, isAimed: boolean) =>
  isAimed
    ? cn("bg-(--wash-press)", option.means === "won" ? "border-mark-green" : "border-mark-red")
    : "border-dashed border-hair-3";

/** What ended this month, until somebody opens its column. */
export function EndedBox({
  lane,
  month,
  isHeld,
  isAimed,
  open,
}: {
  lane: Lane;
  month: string;
  /** Somebody drags a card, */
  isHeld: boolean;
  /** and it is over this one. */
  isAimed: boolean;
  open: () => void;
}) {
  const { stage, option } = lane;
  const { count, sums } = lane.ended!.month;
  const without = withoutRate(sums);
  return (
    <button
      type="button"
      data-stage={stage}
      data-fold=""
      aria-label={`Open ${option.name}`}
      onClick={open}
      className={cn(
        "flex flex-1 cursor-pointer flex-col items-start gap-0.5 rounded-lg border px-(--space-3) pt-[3px] pb-(--space-2) text-left",
        isHeld
          ? cn("relative z-40", heldLook(lane, isAimed))
          : "border-transparent hover:bg-(--wash-on)",
      )}
    >
      <Called {...{ lane }} />
      <span className="text-xs whitespace-pre-line text-text-2 tabular-nums">
        {count
          ? [
              `${counted(count)} in ${month}`,
              ...(isWorth(sums) || without ? [shortSum(sums)] : []),
              ...(without ? [without] : []),
            ].join("\n")
          : `None in ${month}`}
      </span>
    </button>
  );
}
const Called = ({ lane: { option } }: { lane: Lane }) => (
  <span className="flex max-w-full items-center gap-1.5 font-medium">
    <Dot option={option} />
    <span className="truncate" title={option.name}>
      {option.name}
    </span>
  </span>
);

/** The same at the lower edge of a board that is wider than its place, while a card is held. */
export const LowEnds = ({
  lanes,
  isAimed,
}: {
  lanes: Lane[];
  isAimed: (lane: Lane) => boolean;
}) => (
  <div
    data-low=""
    aria-hidden
    // Over the bar of the ticked cards, or nobody sees where they drop.
    className="absolute inset-x-0 bottom-3 z-40 mx-auto flex max-w-sm pop-in gap-2 px-3"
  >
    {lanes.map((lane) => (
      <div
        key={lane.stage}
        data-stage={lane.stage}
        className={cn(
          "surface-pop flex h-16 min-w-0 flex-1 items-center justify-center rounded-lg border px-(--space-3)",
          heldLook(lane, isAimed(lane)),
        )}
      >
        <Called {...{ lane }} />
      </div>
    ))}
  </div>
);
