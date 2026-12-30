import { expect, test } from "vitest";

import { reopensIn } from "../../../src/features/native-blocks/crm/deals/ending";
import type { Option } from "../../../src/sync/records/types";

const stage = (id: string, more = {}): Option => ({ id, name: id, colour: "blue", ...more });
const stages = [
  ...[stage("new"), stage("talks"), stage("offer")],
  ...[stage("won", { means: "won" }), stage("lost", { means: "lost" })],
];
const without = (id: string) =>
  stages.map((one) => (one.id === id ? { ...one, removed: true } : one));

test("a lost deal opens where it was lost, and a won one in the last open stage", () => {
  const lost = { stage: "lost", lost_in: "talks" };
  expect(reopensIn(stages, lost as never)?.id).toBe("talks");
  expect(reopensIn(stages, { stage: "won" } as never)?.id).toBe("offer");
  // The team removed that stage since.
  expect(reopensIn(without("talks"), lost as never)?.id).toBe("new");
  expect(reopensIn(without("offer"), { stage: "won" } as never)?.id).toBe("talks");
});
