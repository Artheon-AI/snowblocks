import { expect, it } from "vitest";

import {
  chosenOf,
  choosing,
  usual,
} from "../../../src/features/native-blocks/crm/board/card-shows";
import { readLayouts } from "../../../src/features/records/table/layout";

/** What a browser gives back after the page is loaded again. */
const kept = (layout: object) => readLayouts(JSON.parse(JSON.stringify({ deal: layout })))["deal"]!;

it("shows the next step to whoever chose before there was one, until they take it off", () => {
  expect(usual.slice(0, 2)).toEqual(["value", "next_step"]);
  expect(chosenOf({})).toBeUndefined();
  const earlier = kept({ card: ["owner", "type"] });
  expect(chosenOf(earlier)).toEqual(["owner", "type", "next_step"]);
  expect(chosenOf(kept({ card: [] }))).toEqual(["next_step"]);
  const without = kept(choosing(["owner", "type"]));
  expect(chosenOf(without)).toEqual(["owner", "type"]);
  expect(chosenOf(kept(choosing([])))).toEqual([]);
  // After a reset the cards show the usual ones, and it can be taken off again.
  const reset = kept({ ...without, ...choosing(undefined) });
  expect(chosenOf(reset)).toBeUndefined();
  expect(chosenOf(kept({ ...reset, ...choosing(["value"]) }))).toEqual(["value"]);
});
