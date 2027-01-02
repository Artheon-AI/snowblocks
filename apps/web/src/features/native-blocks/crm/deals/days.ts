import { isOffered } from "@/sync/records/columns";
import type { Deal } from "@/features/native-blocks/crm/deals";
import type { Option } from "@/sync/records/types";

export type Standing = Deal & { stage?: string | null; lost_in?: string | null };

/** How many days a deal is in its stage, and how many it was in the others before, by the stage. */
export type Spent = { now: number | undefined; before: Record<string, number> };

/**
 * The days of a deal. `saved` is what the server said, and `seen` has what this person did since. A
 * deal that they just moved is in its new stage since today, before the server says so.
 */
export function daysOf(
  saved: Standing,
  seen: Standing,
  daysSince: (moment: string) => number,
): Spent {
  // A move of its card says since when it is in the new stage, and nothing of those before.
  const { since, before } = saved.days_in_stage ?? {};
  const now = since === undefined ? undefined : daysSince(since);
  const earlier = before ?? {};
  if (saved.stage === seen.stage) return { now, before: earlier };
  const left = saved.stage;
  if (!left || now === undefined) return { now: 0, before: earlier };
  return { now: 0, before: { ...earlier, [left]: (earlier[left] ?? 0) + now } };
}

/** One part of the bar. */
export type Part = {
  stage: Option;
  isNow: boolean;
  /** The deal went past it, or was lost in it. */
  isBehind: boolean;
  /** It was lost here. */
  isLost: boolean;
  /** How many days it was here. Nothing if it was not, or if nobody knows. */
  days: number | undefined;
};

export const hasEnded = (stage: Option | undefined) =>
  stage?.means === "won" || stage?.means === "lost";

/**
 * The stages that a deal goes through, in their order. A stage that the team removed is there only
 * for a deal that stands in it.
 */
export function partsOf(options: Option[], { stage, lost_in }: Standing, spent: Spent): Part[] {
  const now = options.find(({ id }) => id === stage);
  const isWon = now?.means === "won";
  const at = now?.means === "lost" ? lost_in : isWon ? undefined : stage;
  const open = options.filter((one) => !hasEnded(one) && (isOffered(one) || one.id === at));
  const place = isWon ? open.length : open.findIndex(({ id }) => id === at);
  return open.map((one, index) => {
    const isNow = one.id === stage;
    return {
      ...{ stage: one, isNow },
      isBehind: index < place || (index === place && !isNow),
      isLost: index === place && now?.means === "lost",
      days: isNow ? spent.now : spent.before[one.id],
    };
  });
}

/** Whether a deal rests on this day. A pause ends by itself on its day. */
export const isPaused = (deal: Pick<Deal, "paused_until"> | undefined, today: string) =>
  !!deal?.paused_until && deal.paused_until > today;

export const inDays = (count: number) => `${String(count)} ${count === 1 ? "day" : "days"}`;
