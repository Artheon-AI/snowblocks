import { expect, it } from "vitest";

import { daysOf, partsOf } from "@/features/native-blocks/crm/deals/days";
import type { Option } from "@/sync/records/types";

const option = (id: string, more: Partial<Option> = {}): Option => ({
  ...{ id, name: id, colour: "blue" as const },
  ...more,
});
const stages = [
  ...[option("new"), option("talks"), option("old", { removed: true }), option("offer")],
  ...[option("won", { means: "won" }), option("lost", { means: "lost" })],
];
/** A deal that came to its stage so many days ago, and was in others before. */
const deal = (stage: string, days: number, before = {}, more = {}) => ({
  ...{ kind: "deal", id: "one", version: 1, name: "Pilot", stage },
  days_in_stage: { since: String(days), before },
  ...more,
});
/** "new 5" for one behind it, "talks 3 now" for its own. */
const said = (saved: ReturnType<typeof deal>, seen = saved) =>
  partsOf(stages, seen, daysOf(saved, seen, Number)).map((part) =>
    [
      part.stage.id,
      part.days,
      part.isNow && "now",
      part.isBehind && "behind",
      part.isLost && "lost",
    ]
      .filter((one) => one !== false && one !== undefined)
      .join(" "),
  );

it("counts the present stage from the last entry, and adds up those behind", () => {
  const twice = deal("talks", 3, { new: 5, talks: 20 });
  expect(said(twice)).toEqual(["new 5 behind", "talks 3 now", "offer"]);
  // Nobody knows how long it was in the first one.
  expect(said(deal("talks", 0))).toEqual(["new behind", "talks 0 now", "offer"]);
});

it("puts a deal into its new stage at once, and its days there with those before", () => {
  const saved = deal("talks", 3, { new: 5, talks: 20 });
  const moved = said(saved, { ...saved, stage: "offer" });
  expect(moved).toEqual(["new 5 behind", "talks 23 behind", "offer 0 now"]);
  expect(said(saved, { ...saved, stage: "new" })).toEqual(["new 0 now", "talks 23", "offer"]);
});

it("ends a won deal behind all stages, and a lost one in the stage where it was lost", () => {
  expect(said(deal("won", 9, { new: 5, offer: 1 }))).toEqual([
    ...["new 5 behind", "talks behind", "offer 1 behind"],
  ]);
  const lost = { lost_in: "talks" };
  expect(said(deal("lost", 9, { new: 5, talks: 2 }, lost))).toEqual([
    ...["new 5 behind", "talks 2 behind lost", "offer"],
  ]);
});

it("shows a stage that the team removed only for a deal that stands in it", () => {
  expect(said(deal("old", 2, { new: 1 }))).toEqual([
    ...["new 1 behind", "talks behind", "old 2 now", "offer"],
  ]);
  expect(said(deal("lost", 2, {}, { lost_in: "old" }))).toContain("old behind lost");
});
